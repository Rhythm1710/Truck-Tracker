package store

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/rhythm/truck-tracker/internal/alertdetect"
	"github.com/rhythm/truck-tracker/internal/models"
)

// Compile-time check: the alert engine talks to Store through this interface.
var _ alertdetect.Store = (*Store)(nil)

// ListGeofencesForDevice returns the circles owned by the truck's owner.
// A missing device and a device with no fences are both an empty list.
func (s *Store) ListGeofencesForDevice(ctx context.Context, deviceID string) ([]models.Geofence, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT g.id::text, g.name, g.lat, g.lng, g.radius_m
		FROM geofences g
		JOIN devices d ON d.owner_id = g.owner_id
		WHERE d.id = $1
		ORDER BY g.created_at`, deviceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanGeofences(rows, false)
}

// LoadAlertSnapshot reads the open idle, over-speed run, and fence presence
// saved for this truck. No row yet is an empty cursor, not an error.
func (s *Store) LoadAlertSnapshot(ctx context.Context, deviceID string) (alertdetect.Snapshot, error) {
	var snap alertdetect.Snapshot
	var idleSince, overSince *time.Time
	var idleLat, idleLng *float64
	var idleMode string
	var idleAlerted, overAlerted bool
	var overCount int
	err := s.pool.QueryRow(ctx, `
		SELECT idle_since, idle_lat, idle_lng, idle_mode, idle_alerted,
		       over_since, over_count, over_alerted
		FROM alert_runtime WHERE device_id = $1`, deviceID).Scan(
		&idleSince, &idleLat, &idleLng, &idleMode, &idleAlerted,
		&overSince, &overCount, &overAlerted,
	)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return snap, err
	}
	if err == nil && idleSince != nil && idleLat != nil && idleLng != nil && idleMode != "" {
		snap.Idle = &alertdetect.IdleCursor{
			Since: *idleSince, Lat: *idleLat, Lng: *idleLng,
			Mode: idleMode, Alerted: idleAlerted,
		}
	}
	if err == nil && overSince != nil && overCount > 0 {
		snap.Over = &alertdetect.OverCursor{
			Since: *overSince, Count: overCount, Alerted: overAlerted,
		}
	}

	rows, err := s.pool.Query(ctx, `
		SELECT geofence_id::text, inside
		FROM geofence_presence WHERE device_id = $1`, deviceID)
	if err != nil {
		return snap, err
	}
	defer rows.Close()
	snap.Inside = map[string]bool{}
	for rows.Next() {
		var id string
		var inside bool
		if err := rows.Scan(&id, &inside); err != nil {
			return snap, err
		}
		snap.Inside[id] = inside
	}
	return snap, rows.Err()
}

// SaveAlertUpdate inserts any new episodes and upserts the cursor.
// The dedupe key makes a repeated episode a no-op.
func (s *Store) SaveAlertUpdate(ctx context.Context, deviceID string, events []alertdetect.Event, snap alertdetect.Snapshot) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	for _, ev := range events {
		details, err := json.Marshal(ev.Details)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO alerts (device_id, type, started_at, details, dedupe_key)
			VALUES ($1, $2, $3, $4::jsonb, $5)
			ON CONFLICT (device_id, dedupe_key) DO NOTHING`,
			deviceID, ev.Type, ev.At.UTC(), details, ev.DedupeKey,
		); err != nil {
			return err
		}
	}

	var idleSince *time.Time
	var idleLat, idleLng *float64
	var idleMode string
	var idleAlerted bool
	if snap.Idle != nil {
		t := snap.Idle.Since.UTC()
		idleSince = &t
		lat, lng := snap.Idle.Lat, snap.Idle.Lng
		idleLat, idleLng = &lat, &lng
		idleMode = snap.Idle.Mode
		idleAlerted = snap.Idle.Alerted
	}
	var overSince *time.Time
	var overCount int
	var overAlerted bool
	if snap.Over != nil {
		t := snap.Over.Since.UTC()
		overSince = &t
		overCount = snap.Over.Count
		overAlerted = snap.Over.Alerted
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO alert_runtime (
		    device_id, idle_since, idle_lat, idle_lng, idle_mode, idle_alerted,
		    over_since, over_count, over_alerted)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
		ON CONFLICT (device_id) DO UPDATE SET
		    idle_since = EXCLUDED.idle_since,
		    idle_lat = EXCLUDED.idle_lat,
		    idle_lng = EXCLUDED.idle_lng,
		    idle_mode = EXCLUDED.idle_mode,
		    idle_alerted = EXCLUDED.idle_alerted,
		    over_since = EXCLUDED.over_since,
		    over_count = EXCLUDED.over_count,
		    over_alerted = EXCLUDED.over_alerted,
		    updated_at = NOW()`,
		deviceID, idleSince, idleLat, idleLng, idleMode, idleAlerted,
		overSince, overCount, overAlerted,
	); err != nil {
		return err
	}

	for id, inside := range snap.Inside {
		if _, err := tx.Exec(ctx, `
			INSERT INTO geofence_presence (device_id, geofence_id, inside)
			VALUES ($1, $2::uuid, $3)
			ON CONFLICT (device_id, geofence_id) DO UPDATE SET
			    inside = EXCLUDED.inside,
			    updated_at = NOW()`,
			deviceID, id, inside,
		); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

// ListAlerts returns recent alerts for trucks the caller owns, newest first.
func (s *Store) ListAlerts(ctx context.Context, ownerID string, limit int) ([]models.Alert, error) {
	limit = clampLimit(limit, 50, 200)
	rows, err := s.pool.Query(ctx, listAlertsSQL, ownerID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.Alert{}
	for rows.Next() {
		var a models.Alert
		var raw []byte
		if err := rows.Scan(
			&a.ID, &a.DeviceID, &a.Plate, &a.Type, &a.At, &raw, &a.Acknowledged,
		); err != nil {
			return nil, err
		}
		if len(raw) == 0 {
			raw = []byte("{}")
		}
		a.Details = raw
		out = append(out, a)
	}
	return out, rows.Err()
}

// AcknowledgeAlert marks one alert seen. ErrNotFound covers a missing id
// and an alert on someone else's truck.
func (s *Store) AcknowledgeAlert(ctx context.Context, ownerID, alertID string) (models.Alert, error) {
	var a models.Alert
	var raw []byte
	err := s.pool.QueryRow(ctx, ackAlertSQL, alertID, ownerID).Scan(
		&a.ID, &a.DeviceID, &a.Plate, &a.Type, &a.At, &raw, &a.Acknowledged,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return models.Alert{}, ErrNotFound
	}
	if err != nil {
		return models.Alert{}, err
	}
	if len(raw) == 0 {
		raw = []byte("{}")
	}
	a.Details = raw
	return a, nil
}

// ListGeofences returns the caller's circles, oldest first.
func (s *Store) ListGeofences(ctx context.Context, ownerID string) ([]models.Geofence, error) {
	rows, err := s.pool.Query(ctx, listGeofencesSQL, ownerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanGeofences(rows, true)
}

// CreateGeofence inserts a circle for ownerID. The id comes from the database.
func (s *Store) CreateGeofence(ctx context.Context, ownerID string, in models.Geofence) (models.Geofence, error) {
	var g models.Geofence
	err := s.pool.QueryRow(ctx, `
		INSERT INTO geofences (owner_id, name, lat, lng, radius_m)
		VALUES ($1, $2, $3, $4, $5)
		RETURNING id::text, name, lat, lng, radius_m, created_at`,
		ownerID, in.Name, in.Lat, in.Lng, in.RadiusM,
	).Scan(&g.ID, &g.Name, &g.Lat, &g.Lng, &g.RadiusM, &g.CreatedAt)
	return g, err
}

// DeleteGeofence removes one of the caller's circles.
// ErrNotFound covers a missing id and someone else's circle.
func (s *Store) DeleteGeofence(ctx context.Context, ownerID, geofenceID string) error {
	tag, err := s.pool.Exec(ctx, deleteGeofenceSQL, geofenceID, ownerID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func scanGeofences(rows pgx.Rows, withCreated bool) ([]models.Geofence, error) {
	out := []models.Geofence{}
	for rows.Next() {
		var g models.Geofence
		var err error
		if withCreated {
			err = rows.Scan(&g.ID, &g.Name, &g.Lat, &g.Lng, &g.RadiusM, &g.CreatedAt)
		} else {
			err = rows.Scan(&g.ID, &g.Name, &g.Lat, &g.Lng, &g.RadiusM)
		}
		if err != nil {
			return nil, err
		}
		out = append(out, g)
	}
	return out, rows.Err()
}

// Owner predicate is $1. The device id is joined, never taken from the caller
// as a way to skip the owner check. Tests lock the predicate in.
const listAlertsSQL = `
	SELECT a.id::text, a.device_id::text, d.plate, a.type, a.started_at, a.details, a.acknowledged
	FROM alerts a
	JOIN devices d ON d.id = a.device_id
	WHERE d.owner_id = $1
	ORDER BY a.started_at DESC
	LIMIT $2`

const ackAlertSQL = `
	UPDATE alerts a
	SET acknowledged = TRUE, acknowledged_at = NOW()
	FROM devices d
	WHERE a.id = $1 AND a.device_id = d.id AND d.owner_id = $2
	RETURNING a.id::text, a.device_id::text, d.plate, a.type, a.started_at, a.details, a.acknowledged`

const listGeofencesSQL = `
	SELECT id::text, name, lat, lng, radius_m, created_at
	FROM geofences
	WHERE owner_id = $1
	ORDER BY created_at`

const deleteGeofenceSQL = `
	DELETE FROM geofences WHERE id = $1 AND owner_id = $2`
