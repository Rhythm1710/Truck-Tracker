package alertdetect

import (
	"testing"
	"time"

	"github.com/rhythm/truck-tracker/internal/models"
)

func base() time.Time {
	return time.Date(2026, 6, 1, 8, 0, 0, 0, time.UTC)
}

func fence() models.Geofence {
	return models.Geofence{ID: "yard", Name: "Yard", Lat: 28.6, Lng: 77.2, RadiusM: 200}
}

func atYard(at time.Time) Point {
	return Point{Lat: 28.6, Lng: 77.2, At: at, Ignition: true, IgnitionKnown: true}
}

// ~1.1 km north of the yard, well outside a 200 m fence.
func away(at time.Time) Point {
	return Point{Lat: 28.61, Lng: 77.2, At: at, Ignition: true, IgnitionKnown: true, SpeedKmh: 40}
}

func typesOf(events []Event) []string {
	out := make([]string, len(events))
	for i, e := range events {
		out[i] = e.Type
	}
	return out
}

func TestGeofenceEnterAndExitOnce(t *testing.T) {
	tr := NewTracker(Config{})
	tr.SetFences([]models.Geofence{fence()})
	start := base()

	// First fix only records "outside". No alert.
	if ev := tr.Add(away(start)); len(ev) != 0 {
		t.Fatalf("baseline events = %v", typesOf(ev))
	}
	entered := tr.Add(atYard(start.Add(time.Minute)))
	if len(entered) != 1 || entered[0].Type != models.AlertGeofenceEnter {
		t.Fatalf("enter = %+v", entered)
	}
	if entered[0].Details.GeofenceName != "Yard" {
		t.Fatalf("name = %q", entered[0].Details.GeofenceName)
	}
	// Still inside: the same episode, not a second alert.
	if ev := tr.Add(atYard(start.Add(2 * time.Minute))); len(ev) != 0 {
		t.Fatalf("second inside = %v", typesOf(ev))
	}
	left := tr.Add(away(start.Add(3 * time.Minute)))
	if len(left) != 1 || left[0].Type != models.AlertGeofenceExit {
		t.Fatalf("exit = %+v", left)
	}
	if ev := tr.Add(away(start.Add(4 * time.Minute))); len(ev) != 0 {
		t.Fatalf("still outside = %v", typesOf(ev))
	}
	// A later entry is a new episode.
	again := tr.Add(atYard(start.Add(5 * time.Minute)))
	if len(again) != 1 || again[0].DedupeKey == entered[0].DedupeKey {
		t.Fatalf("second enter = %+v, first key %s", again, entered[0].DedupeKey)
	}
}

func TestGeofenceBaselineInsideDoesNotAlert(t *testing.T) {
	tr := NewTracker(Config{})
	tr.SetFences([]models.Geofence{fence()})
	if ev := tr.Add(atYard(base())); len(ev) != 0 {
		t.Fatalf("already inside = %v", typesOf(ev))
	}
	left := tr.Add(away(base().Add(time.Minute)))
	if len(left) != 1 || left[0].Type != models.AlertGeofenceExit {
		t.Fatalf("exit after baseline = %+v", left)
	}
}

func TestIdleThresholdAndDebounce(t *testing.T) {
	tr := NewTracker(Config{IdleMin: 10 * time.Minute, IdleRadiusM: 50})
	start := base()
	if ev := tr.Add(atYard(start)); len(ev) != 0 {
		t.Fatalf("anchor = %v", typesOf(ev))
	}
	if ev := tr.Add(atYard(start.Add(9*time.Minute + 59*time.Second))); len(ev) != 0 {
		t.Fatalf("under threshold = %v", typesOf(ev))
	}
	hit := tr.Add(atYard(start.Add(10 * time.Minute)))
	if len(hit) != 1 || hit[0].Type != models.AlertIdle {
		t.Fatalf("threshold = %+v", hit)
	}
	if hit[0].Details.SpeedFallback {
		t.Fatal("known ignition should not use the speed fallback")
	}
	if hit[0].Details.DurationSec != 600 {
		t.Fatalf("duration = %d", hit[0].Details.DurationSec)
	}
	// More pings in the same dwell are the same episode.
	if ev := tr.Add(atYard(start.Add(20 * time.Minute))); len(ev) != 0 {
		t.Fatalf("still idle = %v", typesOf(ev))
	}
	// Driving away ends it. Sitting again is a new alert.
	moved := atYard(start.Add(21 * time.Minute))
	moved.Lat = 28.61
	if ev := tr.Add(moved); len(ev) != 0 {
		t.Fatalf("departure = %v", typesOf(ev))
	}
	parked := atYard(start.Add(22 * time.Minute))
	parked.Lat = 28.61
	tr.Add(parked)
	again := tr.Add(parkedAt(parked, start.Add(32*time.Minute)))
	if len(again) != 1 || again[0].DedupeKey == hit[0].DedupeKey {
		t.Fatalf("second idle = %+v", again)
	}
}

func parkedAt(p Point, at time.Time) Point {
	p.At = at
	return p
}

func TestIdleEngineOffDoesNotAlert(t *testing.T) {
	tr := NewTracker(Config{IdleMin: 10 * time.Minute})
	start := base()
	off := atYard(start)
	off.Ignition = false
	off.IgnitionKnown = true
	tr.Add(off)
	later := off
	later.At = start.Add(30 * time.Minute)
	if ev := tr.Add(later); len(ev) != 0 {
		t.Fatalf("engine off = %v", typesOf(ev))
	}
}

func TestIdleSpeedFallbackWhenIgnitionUnknown(t *testing.T) {
	tr := NewTracker(Config{IdleMin: 10 * time.Minute, IdleMaxSpeed: 1})
	start := base()
	still := Point{Lat: 28.6, Lng: 77.2, At: start, SpeedKmh: 0}
	tr.Add(still)
	still.At = start.Add(10 * time.Minute)
	hit := tr.Add(still)
	if len(hit) != 1 || !hit[0].Details.SpeedFallback {
		t.Fatalf("speed fallback = %+v", hit)
	}
	// A reported speed above the cutoff is not "about 0", so it breaks the dwell.
	rolling := still
	rolling.At = start.Add(11 * time.Minute)
	rolling.SpeedKmh = 12
	if ev := tr.Add(rolling); len(ev) != 0 {
		t.Fatalf("moving with unknown ignition = %v", typesOf(ev))
	}
}

func TestOverspeedSpikeVersusSustained(t *testing.T) {
	tr := NewTracker(Config{OverspeedKmh: 80})
	start := base()
	// One fast sample between two slow ones is a spike.
	for i, speed := range []float64{30, 140, 30} {
		p := atYard(start.Add(time.Duration(i) * 10 * time.Second))
		p.SpeedKmh = speed
		if ev := tr.Add(p); len(ev) != 0 {
			t.Fatalf("spike ping %d = %v", i, typesOf(ev))
		}
	}
	// Two consecutive samples over the limit are one alert. A third does not repeat it.
	var first Event
	for i, speed := range []float64{90, 95, 110} {
		p := atYard(start.Add(time.Minute + time.Duration(i)*10*time.Second))
		p.SpeedKmh = speed
		ev := tr.Add(p)
		if i < 1 {
			if len(ev) != 0 {
				t.Fatalf("first fast ping alerted: %v", typesOf(ev))
			}
			continue
		}
		if i == 1 {
			if len(ev) != 1 || ev[0].Type != models.AlertOverspeed {
				t.Fatalf("sustained = %+v", ev)
			}
			first = ev[0]
			if ev[0].Details.LimitKmh != 80 {
				t.Fatalf("limit = %v", ev[0].Details.LimitKmh)
			}
			continue
		}
		if len(ev) != 0 {
			t.Fatalf("third fast ping = %v", typesOf(ev))
		}
	}
	// Dropping under the limit ends the run. The next pair is a new alert.
	slow := atYard(start.Add(2 * time.Minute))
	slow.SpeedKmh = 40
	if ev := tr.Add(slow); len(ev) != 0 {
		t.Fatalf("slow = %v", typesOf(ev))
	}
	for i, speed := range []float64{88, 92} {
		p := atYard(start.Add(3*time.Minute + time.Duration(i)*10*time.Second))
		p.SpeedKmh = speed
		ev := tr.Add(p)
		if i == 0 && len(ev) != 0 {
			t.Fatalf("new run first ping = %v", typesOf(ev))
		}
		if i == 1 {
			if len(ev) != 1 || ev[0].DedupeKey == first.DedupeKey {
				t.Fatalf("second episode = %+v", ev)
			}
		}
	}
}

func TestOverspeedComputedWhenReportedSpeedMissing(t *testing.T) {
	tr := NewTracker(Config{OverspeedKmh: 80, IdleMaxSpeed: 1})
	start := base()
	// ~500 m north in 10 s is 180 km/h. Reported speed is 0, so we compute it.
	// The first gap arms the run; the second consecutive fast gap alerts.
	lats := []float64{28.6, 28.6045, 28.6090}
	var hit []Event
	for i, lat := range lats {
		p := Point{Lat: lat, Lng: 77.2, At: start.Add(time.Duration(i) * 10 * time.Second)}
		ev := tr.Add(p)
		if i < 2 && len(ev) != 0 {
			t.Fatalf("computed ping %d = %v", i, typesOf(ev))
		}
		if i == 2 {
			hit = ev
		}
	}
	if len(hit) != 1 || hit[0].Type != models.AlertOverspeed {
		t.Fatalf("computed sustained = %+v", hit)
	}
	if hit[0].Details.SpeedKmh < 80 {
		t.Fatalf("computed speed = %v", hit[0].Details.SpeedKmh)
	}
}

func TestOverspeedReportedSpeedBeatsAPositionJump(t *testing.T) {
	tr := NewTracker(Config{OverspeedKmh: 80})
	start := base()
	// A 1 km jump with a reported 20 km/h is a GPS spike, not over-speed.
	a := Point{Lat: 28.6, Lng: 77.2, SpeedKmh: 20, At: start}
	b := Point{Lat: 28.61, Lng: 77.2, SpeedKmh: 20, At: start.Add(10 * time.Second)}
	c := Point{Lat: 28.6, Lng: 77.2, SpeedKmh: 20, At: start.Add(20 * time.Second)}
	for _, p := range []Point{a, b, c} {
		if ev := tr.Add(p); len(ev) != 0 {
			t.Fatalf("jump with low reported speed = %v", typesOf(ev))
		}
	}
}

func TestRestoreDoesNotRepeatOpenEpisode(t *testing.T) {
	cfg := Config{IdleMin: 10 * time.Minute, IdleRadiusM: 50, OverspeedKmh: 80}
	fences := []models.Geofence{fence()}
	tr := NewTracker(cfg)
	tr.SetFences(fences)
	start := base()
	tr.Add(away(start))
	tr.Add(atYard(start.Add(time.Minute)))      // enter
	tr.Add(atYard(start.Add(11 * time.Minute))) // idle
	fast := atYard(start.Add(12 * time.Minute))
	fast.SpeedKmh = 90
	tr.Add(fast)
	fast2 := atYard(start.Add(12*time.Minute + 10*time.Second))
	fast2.SpeedKmh = 91
	tr.Add(fast2)

	next := Restore(cfg, fences, tr.Snapshot())
	// Same fence, still idle, still fast: nothing new.
	still := atYard(start.Add(13 * time.Minute))
	still.SpeedKmh = 96
	if ev := next.Add(still); len(ev) != 0 {
		t.Fatalf("restored tracker re-fired: %v", typesOf(ev))
	}
	// Leaving the fence is a new transition the cursor did not already emit.
	left := next.Add(away(start.Add(14 * time.Minute)))
	if len(left) != 1 || left[0].Type != models.AlertGeofenceExit {
		t.Fatalf("exit after restore = %+v", left)
	}
}
