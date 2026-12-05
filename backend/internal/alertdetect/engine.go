package alertdetect

import (
	"context"
	"sync"

	"github.com/rhythm/truck-tracker/internal/models"
)

// Store is the persistence the engine needs. *store.Store implements it.
type Store interface {
	ListGeofencesForDevice(ctx context.Context, deviceID string) ([]models.Geofence, error)
	LoadAlertSnapshot(ctx context.Context, deviceID string) (Snapshot, error)
	SaveAlertUpdate(ctx context.Context, deviceID string, events []Event, snap Snapshot) error
}

// Engine keeps one tracker per device and writes each new alert.
// The position subscriber calls Observe after the fix is stored.
type Engine struct {
	cfg     Config
	store   Store
	mu      sync.Mutex
	devices map[string]*Tracker
}

func NewEngine(cfg Config, st Store) *Engine {
	return &Engine{
		cfg:     cfg.normalized(),
		store:   st,
		devices: make(map[string]*Tracker),
	}
}

// Observe folds one stored fix into that truck's alert cursor.
func (e *Engine) Observe(ctx context.Context, p models.Position) error {
	if e == nil || e.store == nil || p.DeviceID == "" {
		return nil
	}
	pt, ok := pointFrom(p)
	if !ok {
		return nil
	}
	e.mu.Lock()
	defer e.mu.Unlock()

	fences, err := e.store.ListGeofencesForDevice(ctx, p.DeviceID)
	if err != nil {
		return err
	}
	tr, ok := e.devices[p.DeviceID]
	if !ok {
		snap, err := e.store.LoadAlertSnapshot(ctx, p.DeviceID)
		if err != nil {
			return err
		}
		tr = Restore(e.cfg, fences, snap)
		e.devices[p.DeviceID] = tr
	} else {
		tr.SetFences(fences)
	}
	events := tr.Add(pt)
	if err := e.store.SaveAlertUpdate(ctx, p.DeviceID, events, tr.Snapshot()); err != nil {
		// The in-memory cursor no longer matches the database. Drop it so
		// the next fix reloads the last saved episode.
		delete(e.devices, p.DeviceID)
		return err
	}
	return nil
}

func pointFrom(p models.Position) (Point, bool) {
	at := p.RecvAt
	if at.IsZero() {
		at = p.DeviceAt
	}
	pt := Point{
		Lat: p.Lat, Lng: p.Lng, SpeedKmh: p.SpeedKmh, At: at,
		Ignition: p.Ignition, IgnitionKnown: p.IgnitionKnown,
	}
	if !validPoint(pt) {
		return Point{}, false
	}
	return pt, true
}
