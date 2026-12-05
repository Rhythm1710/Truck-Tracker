package alertdetect

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/rhythm/truck-tracker/internal/models"
)

type memStore struct {
	fences []models.Geofence
	snap   Snapshot
	events []Event
	saves  int
	fail   bool
}

func (m *memStore) ListGeofencesForDevice(context.Context, string) ([]models.Geofence, error) {
	return append([]models.Geofence(nil), m.fences...), nil
}

func (m *memStore) LoadAlertSnapshot(context.Context, string) (Snapshot, error) {
	return copySnap(m.snap), nil
}

func (m *memStore) SaveAlertUpdate(_ context.Context, _ string, events []Event, snap Snapshot) error {
	m.saves++
	if m.fail && m.saves == 1 {
		return errors.New("db down")
	}
	m.events = append(m.events, events...)
	m.snap = copySnap(snap)
	return nil
}

func copySnap(s Snapshot) Snapshot {
	out := Snapshot{Inside: map[string]bool{}}
	for id, in := range s.Inside {
		out.Inside[id] = in
	}
	if s.Idle != nil {
		c := *s.Idle
		out.Idle = &c
	}
	if s.Over != nil {
		c := *s.Over
		out.Over = &c
	}
	return out
}

func pos(at time.Time, lat float64, speed float64) models.Position {
	return models.Position{
		DeviceID: "dev-1", Lat: lat, Lng: 77.2, SpeedKmh: speed,
		Ignition: true, IgnitionKnown: true, RecvAt: at,
	}
}

func TestEngineDebounceAcrossRestart(t *testing.T) {
	start := base()
	st := &memStore{fences: []models.Geofence{fence()}}
	cfg := Config{IdleMin: 10 * time.Minute, IdleRadiusM: 50, OverspeedKmh: 80}
	eng := NewEngine(cfg, st)

	// Outside, then inside, then sit long enough to idle, with two fast pings.
	steps := []models.Position{
		pos(start, 28.61, 40),
		pos(start.Add(time.Minute), 28.6, 0),
		pos(start.Add(11*time.Minute), 28.6, 0),
		pos(start.Add(12*time.Minute), 28.6, 90),
		pos(start.Add(12*time.Minute+10*time.Second), 28.6, 92),
		pos(start.Add(13*time.Minute), 28.6, 93),
	}
	for _, p := range steps {
		if err := eng.Observe(context.Background(), p); err != nil {
			t.Fatal(err)
		}
	}
	if got := countType(st.events, models.AlertGeofenceEnter); got != 1 {
		t.Fatalf("enter = %d", got)
	}
	if got := countType(st.events, models.AlertIdle); got != 1 {
		t.Fatalf("idle = %d", got)
	}
	if got := countType(st.events, models.AlertOverspeed); got != 1 {
		t.Fatalf("overspeed = %d", got)
	}

	// A new process loads the cursor and must not insert those episodes again.
	eng2 := NewEngine(cfg, st)
	if err := eng2.Observe(context.Background(), pos(start.Add(14*time.Minute), 28.6, 94)); err != nil {
		t.Fatal(err)
	}
	if got := len(st.events); got != 3 {
		t.Fatalf("events after restart = %d, want 3 (%v)", got, typesOf(st.events))
	}
	// Leaving is a new episode.
	if err := eng2.Observe(context.Background(), pos(start.Add(15*time.Minute), 28.61, 40)); err != nil {
		t.Fatal(err)
	}
	if got := countType(st.events, models.AlertGeofenceExit); got != 1 {
		t.Fatalf("exit = %d", got)
	}
}

func TestEngineDropsCursorWhenSaveFails(t *testing.T) {
	st := &memStore{fail: true}
	eng := NewEngine(Config{}, st)
	p := pos(base(), 28.6, 0)
	if err := eng.Observe(context.Background(), p); err == nil {
		t.Fatal("expected save error")
	}
	if _, ok := eng.devices[p.DeviceID]; ok {
		t.Fatal("failed save left the in-memory cursor in place")
	}
}

func countType(events []Event, typ string) int {
	n := 0
	for _, e := range events {
		if e.Type == typ {
			n++
		}
	}
	return n
}
