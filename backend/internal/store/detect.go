package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/rhythm/truck-tracker/internal/models"
	"github.com/rhythm/truck-tracker/internal/tripdetect"
)

// Compile-time check: the engine talks to Store through this interface.
var _ tripdetect.Store = (*Store)(nil)

// DetectionBounds returns the open segment to resume, if any, and the end of
// the latest closed stop. The engine uses it to decide how far to replay.
func (s *Store) DetectionBounds(ctx context.Context, deviceID string) (tripdetect.Bounds, error) {
	var b tripdetect.Bounds
	var openStart *time.Time
	err := s.pool.QueryRow(ctx, `
		SELECT MIN(started_at) FROM (
			SELECT started_at FROM stops WHERE device_id = $1 AND open
			UNION ALL
			SELECT started_at FROM trips WHERE device_id = $1 AND open
		) q`, deviceID).Scan(&openStart)
	if err != nil {
		return b, err
	}
	if openStart != nil {
		b.HasOpen = true
		b.OpenStart = *openStart
	}

	var closedEnd *time.Time
	err = s.pool.QueryRow(ctx, `
		SELECT ended_at FROM stops
		WHERE device_id = $1 AND NOT open
		ORDER BY ended_at DESC
		LIMIT 1`, deviceID).Scan(&closedEnd)
	if errors.Is(err, pgx.ErrNoRows) {
		return b, nil
	}
	if err != nil {
		return b, err
	}
	if closedEnd != nil {
		b.HasClosed = true
		b.ClosedEnd = *closedEnd
	}
	return b, nil
}

// ListPositionsSince returns fixes at or after since, oldest first.
// Internal: the caller already resolved the device from its own ping.
func (s *Store) ListPositionsSince(ctx context.Context, deviceID string, since time.Time) ([]models.Position, error) {
	rows, err := s.pool.Query(ctx, `
		SELECT lat, lng, speed_kmh, heading, ignition, device_at, recv_at
		FROM positions
		WHERE device_id = $1 AND recv_at >= $2
		ORDER BY recv_at ASC`, deviceID, since)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.Position{}
	for rows.Next() {
		var p models.Position
		var spd, hdg float32
		if err := rows.Scan(
			&p.Lat, &p.Lng, &spd, &hdg, &p.Ignition, &p.DeviceAt, &p.RecvAt,
		); err != nil {
			return nil, err
		}
		p.SpeedKmh = float64(spd)
		p.Heading = float64(hdg)
		p.DeviceID = deviceID
		out = append(out, p)
	}
	return out, rows.Err()
}

// SaveDetection upserts the detector's current picture for one device.
// closeStale marks any other open row for that device finished, which is how
// a restart drops a segment the rebuild no longer considers open.
func (s *Store) SaveDetection(ctx context.Context, deviceID string, stops []models.Stop, trips []models.Trip, closeStale bool) error {
	if len(stops) == 0 && len(trips) == 0 && !closeStale {
		return nil
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	for _, st := range stops {
		if _, err := tx.Exec(ctx, upsertStopSQL,
			deviceID, st.Start.UTC(), st.End.UTC(), st.Lat, st.Lng, st.Open,
		); err != nil {
			return err
		}
	}
	for _, tr := range trips {
		if _, err := tx.Exec(ctx, upsertTripSQL,
			deviceID, tr.Start.UTC(), tr.End.UTC(),
			tr.StartLat, tr.StartLng, tr.EndLat, tr.EndLng,
			tr.DistanceM, float32(tr.MaxSpeedKmh), float32(tr.AvgSpeedKmh), tr.Open,
		); err != nil {
			return err
		}
	}
	if closeStale {
		if err := closeStaleOpen(ctx, tx, deviceID, stops, trips); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func closeStaleOpen(ctx context.Context, tx pgx.Tx, deviceID string, stops []models.Stop, trips []models.Trip) error {
	stopKeep := make([]time.Time, 0)
	for _, st := range stops {
		if st.Open {
			stopKeep = append(stopKeep, st.Start.UTC())
		}
	}
	tripKeep := make([]time.Time, 0)
	for _, tr := range trips {
		if tr.Open {
			tripKeep = append(tripKeep, tr.Start.UTC())
		}
	}
	if err := closeOpenExcept(ctx, tx, "stops", deviceID, stopKeep); err != nil {
		return err
	}
	return closeOpenExcept(ctx, tx, "trips", deviceID, tripKeep)
}

// closeOpenExcept finishes open rows for one device except the starts we just
// wrote. An empty keep list closes every open row. The table name is one of
// the two constants below, never request input.
func closeOpenExcept(ctx context.Context, tx pgx.Tx, table, deviceID string, keep []time.Time) error {
	if table != "stops" && table != "trips" {
		return fmt.Errorf("close open: unknown table %q", table)
	}
	if len(keep) == 0 {
		_, err := tx.Exec(ctx,
			`UPDATE `+table+` SET open = FALSE, updated_at = NOW() WHERE device_id = $1 AND open`,
			deviceID)
		return err
	}
	_, err := tx.Exec(ctx,
		`UPDATE `+table+` SET open = FALSE, updated_at = NOW()
		 WHERE device_id = $1 AND open AND NOT (started_at = ANY($2::timestamptz[]))`,
		deviceID, keep)
	return err
}

// ListTrips returns trips for a device the caller owns, newest start first.
// ErrNotFound covers a missing device and a device owned by someone else.
func (s *Store) ListTrips(ctx context.Context, ownerID, deviceID string, from, to time.Time, limit int) ([]models.Trip, error) {
	if err := s.requireOwned(ctx, ownerID, deviceID); err != nil {
		return nil, err
	}
	limit = clampLimit(limit, 100, 500)
	rows, err := s.pool.Query(ctx, listTripsSQL, deviceID, ownerID, from, to, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.Trip{}
	for rows.Next() {
		var tr models.Trip
		var maxS, avgS float32
		if err := rows.Scan(
			&tr.ID, &tr.Start, &tr.End,
			&tr.StartLat, &tr.StartLng, &tr.EndLat, &tr.EndLng,
			&tr.DistanceM, &maxS, &avgS, &tr.Open,
		); err != nil {
			return nil, err
		}
		tr.DeviceID = deviceID
		tr.MaxSpeedKmh = float64(maxS)
		tr.AvgSpeedKmh = float64(avgS)
		tr.DurationSec = durationSec(tr.Start, tr.End)
		out = append(out, tr)
	}
	return out, rows.Err()
}

// ListStops returns stops for a device the caller owns, newest start first.
func (s *Store) ListStops(ctx context.Context, ownerID, deviceID string, from, to time.Time, limit int) ([]models.Stop, error) {
	if err := s.requireOwned(ctx, ownerID, deviceID); err != nil {
		return nil, err
	}
	limit = clampLimit(limit, 100, 500)
	rows, err := s.pool.Query(ctx, listStopsSQL, deviceID, ownerID, from, to, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []models.Stop{}
	for rows.Next() {
		var st models.Stop
		if err := rows.Scan(
			&st.ID, &st.Start, &st.End, &st.Lat, &st.Lng, &st.Open,
		); err != nil {
			return nil, err
		}
		st.DeviceID = deviceID
		st.DurationSec = durationSec(st.Start, st.End)
		out = append(out, st)
	}
	return out, rows.Err()
}

func (s *Store) requireOwned(ctx context.Context, ownerID, deviceID string) error {
	var one int
	err := s.pool.QueryRow(ctx,
		`SELECT 1 FROM devices WHERE id = $1 AND owner_id = $2`,
		deviceID, ownerID,
	).Scan(&one)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	return err
}

func clampLimit(n, def, max int) int {
	if n <= 0 || n > max {
		return def
	}
	return n
}

func durationSec(start, end time.Time) int64 {
	if end.Before(start) {
		return 0
	}
	return int64(end.Sub(start).Seconds())
}

const upsertStopSQL = `
	INSERT INTO stops (device_id, started_at, ended_at, lat, lng, open)
	VALUES ($1, $2, $3, $4, $5, $6)
	ON CONFLICT (device_id, started_at) DO UPDATE
	SET ended_at = EXCLUDED.ended_at,
	    lat = EXCLUDED.lat,
	    lng = EXCLUDED.lng,
	    open = EXCLUDED.open,
	    updated_at = NOW()`

const upsertTripSQL = `
	INSERT INTO trips (
	    device_id, started_at, ended_at,
	    start_lat, start_lng, end_lat, end_lng,
	    distance_m, max_speed_kmh, avg_speed_kmh, open)
	VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
	ON CONFLICT (device_id, started_at) DO UPDATE
	SET ended_at = EXCLUDED.ended_at,
	    start_lat = EXCLUDED.start_lat,
	    start_lng = EXCLUDED.start_lng,
	    end_lat = EXCLUDED.end_lat,
	    end_lng = EXCLUDED.end_lng,
	    distance_m = EXCLUDED.distance_m,
	    max_speed_kmh = EXCLUDED.max_speed_kmh,
	    avg_speed_kmh = EXCLUDED.avg_speed_kmh,
	    open = EXCLUDED.open,
	    updated_at = NOW()`

// Owner predicate is $2 and the device id is $1. Tests lock that in.
const listTripsSQL = `
	SELECT t.id::text, t.started_at, t.ended_at,
	       t.start_lat, t.start_lng, t.end_lat, t.end_lng,
	       t.distance_m, t.max_speed_kmh, t.avg_speed_kmh, t.open
	FROM trips t
	JOIN devices d ON d.id = t.device_id
	WHERE d.id = $1 AND d.owner_id = $2
	  AND t.started_at <= $4
	  AND t.ended_at >= $3
	ORDER BY t.started_at DESC
	LIMIT $5`

const listStopsSQL = `
	SELECT s.id::text, s.started_at, s.ended_at, s.lat, s.lng, s.open
	FROM stops s
	JOIN devices d ON d.id = s.device_id
	WHERE d.id = $1 AND d.owner_id = $2
	  AND s.started_at <= $4
	  AND s.ended_at >= $3
	ORDER BY s.started_at DESC
	LIMIT $5`
