package tripdetect

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/rhythm/truck-tracker/internal/models"
)

func TestReplaySince(t *testing.T) {
	now := time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)
	if got := replaySince(now, Bounds{}); !got.Equal(now.Add(-replayLookback)) {
		t.Fatalf("cold start %s", got)
	}
	open := now.Add(-2 * time.Hour)
	if got := replaySince(now, Bounds{HasOpen: true, OpenStart: open}); !got.Equal(open) {
		t.Fatalf("open segment %s, want %s", got, open)
	}
	ancient := now.Add(-replayMaxAge - time.Hour)
	if got := replaySince(now, Bounds{HasOpen: true, OpenStart: ancient}); !got.Equal(now.Add(-replayMaxAge)) {
		t.Fatalf("open segment older than the cap: %s", got)
	}
	closed := now.Add(-3 * time.Hour)
	want := closed.Add(time.Microsecond)
	if got := replaySince(now, Bounds{HasClosed: true, ClosedEnd: closed}); !got.Equal(want) {
		t.Fatalf("after closed stop %s, want %s", got, want)
	}
	oldClosed := now.Add(-48 * time.Hour)
	if got := replaySince(now, Bounds{HasClosed: true, ClosedEnd: oldClosed}); !got.Equal(now.Add(-replayLookback)) {
		t.Fatalf("stale closed stop should fall back to the lookback, got %s", got)
	}
}

type memStore struct {
	positions []models.Position
	bounds    Bounds
	saves     []saveCall
	listCalls int
	failOn    int
}

type saveCall struct {
	deviceID   string
	stops      []models.Stop
	trips      []models.Trip
	closeStale bool
}

func (m *memStore) DetectionBounds(context.Context, string) (Bounds, error) {
	return m.bounds, nil
}

func (m *memStore) ListPositionsSince(_ context.Context, deviceID string, since time.Time) ([]models.Position, error) {
	m.listCalls++
	out := []models.Position{}
	for _, p := range m.positions {
		if p.DeviceID == deviceID && !p.RecvAt.Before(since) {
			out = append(out, p)
		}
	}
	return out, nil
}

func (m *memStore) SaveDetection(_ context.Context, deviceID string, stops []models.Stop, trips []models.Trip, closeStale bool) error {
	m.saves = append(m.saves, saveCall{deviceID: deviceID, stops: stops, trips: trips, closeStale: closeStale})
	if m.failOn > 0 && len(m.saves) == m.failOn {
		return errors.New("db down")
	}
	return nil
}

func TestEngineObserveSeedsThenIncrements(t *testing.T) {
	start := baseTime()
	st := &memStore{positions: []models.Position{
		{DeviceID: "dev-1", Lat: 28.6, Lng: 77.2, RecvAt: start},
		{DeviceID: "dev-1", Lat: 28.6, Lng: 77.2, RecvAt: start.Add(10 * time.Minute)},
	}}
	eng := NewEngine(testCfg(), st)
	if err := eng.Observe(context.Background(), st.positions[1]); err != nil {
		t.Fatal(err)
	}
	if st.listCalls != 1 {
		t.Fatalf("list calls after seed = %d", st.listCalls)
	}
	if len(st.saves) != 1 || !st.saves[0].closeStale {
		t.Fatalf("seed save = %+v", st.saves)
	}
	if len(st.saves[0].stops) != 1 || !st.saves[0].stops[0].Open {
		t.Fatalf("seed stops = %+v", st.saves[0].stops)
	}
	seedStart := st.saves[0].stops[0].Start

	next := models.Position{DeviceID: "dev-1", Lat: 28.6, Lng: 77.2, RecvAt: start.Add(12 * time.Minute)}
	if err := eng.Observe(context.Background(), next); err != nil {
		t.Fatal(err)
	}
	if st.listCalls != 1 {
		t.Fatal("incremental fix reloaded history")
	}
	last := st.saves[len(st.saves)-1]
	if last.closeStale {
		t.Fatal("incremental save closed unrelated open rows")
	}
	if len(last.stops) != 1 || !last.stops[0].Open || !last.stops[0].Start.Equal(seedStart) {
		t.Fatalf("extended stop = %+v", last.stops)
	}
	if !last.stops[0].End.Equal(trunc(next.RecvAt)) {
		t.Fatalf("stop end = %s", last.stops[0].End)
	}
}

func TestEngineDropsStateWhenSaveFails(t *testing.T) {
	start := baseTime()
	st := &memStore{
		failOn: 2,
		positions: []models.Position{
			{DeviceID: "dev-1", Lat: 28.6, Lng: 77.2, RecvAt: start},
			{DeviceID: "dev-1", Lat: 28.6, Lng: 77.2, RecvAt: start.Add(10 * time.Minute)},
		},
	}
	eng := NewEngine(testCfg(), st)
	if err := eng.Observe(context.Background(), st.positions[1]); err != nil {
		t.Fatal(err)
	}
	err := eng.Observe(context.Background(), models.Position{
		DeviceID: "dev-1", Lat: 28.6, Lng: 77.2, RecvAt: start.Add(11 * time.Minute),
	})
	if err == nil {
		t.Fatal("expected save error")
	}
	if st.listCalls != 1 {
		t.Fatalf("list calls = %d", st.listCalls)
	}
	if err := eng.Observe(context.Background(), models.Position{
		DeviceID: "dev-1", Lat: 28.6, Lng: 77.2, RecvAt: start.Add(12 * time.Minute),
	}); err != nil {
		t.Fatal(err)
	}
	if st.listCalls != 2 {
		t.Fatalf("list calls after dropped state = %d, want a rebuild", st.listCalls)
	}
	if !st.saves[len(st.saves)-1].closeStale {
		t.Fatal("rebuild should reconcile stale open rows")
	}
}
