package tripdetect

import (
	"context"
	"sync"
	"time"

	"github.com/rhythm/truck-tracker/internal/models"
)

const (
	// replayLookback is how far a cold start reads when the truck has nothing
	// open to resume.
	replayLookback = 24 * time.Hour
	// replayMaxAge caps a restart rebuild so a truck parked for weeks does
	// not pull its whole history into memory on the next fix.
	replayMaxAge = 7 * 24 * time.Hour
)

// Bounds is the persisted detection edge for one truck.
type Bounds struct {
	OpenStart time.Time
	HasOpen   bool
	ClosedEnd time.Time
	HasClosed bool
}

// Store is the persistence the engine needs. *store.Store implements it.
type Store interface {
	DetectionBounds(ctx context.Context, deviceID string) (Bounds, error)
	ListPositionsSince(ctx context.Context, deviceID string, since time.Time) ([]models.Position, error)
	SaveDetection(ctx context.Context, deviceID string, stops []models.Stop, trips []models.Trip, closeStale bool) error
}

// Engine keeps one tracker per device and writes each change.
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

// Observe folds one stored fix into that truck's stops and trips.
func (e *Engine) Observe(ctx context.Context, p models.Position) error {
	if e == nil || e.store == nil || p.DeviceID == "" {
		return nil
	}
	pt, ok := PointFromPosition(p)
	if !ok {
		return nil
	}
	e.mu.Lock()
	defer e.mu.Unlock()

	tr, ok := e.devices[p.DeviceID]
	if !ok {
		res, rebuilt, err := e.rebuild(ctx, p.DeviceID, pt)
		if err != nil {
			return err
		}
		if err := e.store.SaveDetection(ctx, p.DeviceID, res.Stops, res.Trips, true); err != nil {
			return err
		}
		e.devices[p.DeviceID] = rebuilt
		return nil
	}
	delta := tr.Add(pt)
	if err := e.store.SaveDetection(ctx, p.DeviceID, delta.Stops, delta.Trips, false); err != nil {
		// The in-memory dwell no longer matches the database. Drop it so
		// the next fix rebuilds from stored positions.
		delete(e.devices, p.DeviceID)
		return err
	}
	return nil
}

func (e *Engine) rebuild(ctx context.Context, deviceID string, current Point) (Result, *Tracker, error) {
	bounds, err := e.store.DetectionBounds(ctx, deviceID)
	if err != nil {
		return Result{}, nil, err
	}
	since := replaySince(current.At, bounds)
	rows, err := e.store.ListPositionsSince(ctx, deviceID, since)
	if err != nil {
		return Result{}, nil, err
	}
	pts := make([]Point, 0, len(rows)+1)
	for _, row := range rows {
		pt, ok := PointFromPosition(row)
		if ok {
			pts = append(pts, pt)
		}
	}
	if !containsPoint(pts, current) {
		pts = append(pts, current)
	}
	res, tr := DetectTracked(pts, e.cfg)
	return res, tr, nil
}

func containsPoint(pts []Point, p Point) bool {
	for i := len(pts) - 1; i >= 0; i-- {
		if pts[i].At.Equal(p.At) && pts[i].Lat == p.Lat && pts[i].Lng == p.Lng {
			return true
		}
		// Fixes are in receive order. Once we're well before this one, stop.
		if p.At.Sub(pts[i].At) > time.Minute {
			break
		}
	}
	return false
}

// replaySince picks the first fix a restart should replay.
// An open stop or trip wins, so its start time stays stable. Otherwise replay
// begins just after the last closed stop, and never further back than the
// lookback window (or the max age, for a very old open segment).
func replaySince(now time.Time, b Bounds) time.Time {
	if now.IsZero() {
		now = time.Now().UTC()
	}
	floor := now.Add(-replayMaxAge)
	if b.HasOpen && !b.OpenStart.IsZero() {
		if b.OpenStart.Before(floor) {
			return floor
		}
		return b.OpenStart
	}
	since := now.Add(-replayLookback)
	if b.HasClosed && !b.ClosedEnd.IsZero() && b.ClosedEnd.After(since) {
		return b.ClosedEnd.Add(time.Microsecond)
	}
	if since.Before(floor) {
		return floor
	}
	return since
}
