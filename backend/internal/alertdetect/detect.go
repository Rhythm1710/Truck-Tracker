// Package alertdetect turns a truck's location fixes into geofence, idle,
// and over-speed alerts.
//
// Each rule emits one alert per continuous episode. Later pings that are
// still inside the same fence, the same idle dwell, or the same over-speed
// run do not emit again. A new episode (a fresh crossing, a new dwell, a
// new run after the speed drops) emits its own alert.
//
// Distance uses tripdetect.DistanceMeters so a meter here is the same meter
// the stop and trip detector uses.
//
// Idle: the engine must be on, and the truck must stay within IdleRadiusM of
// the anchor fix for at least IdleMin (default 10 minutes). Position.IgnitionKnown
// is false when the ping has no usable ignition flag — GT06 location frames
// only set it when course-status bit 6 is set; PT06's ACC byte and alarm
// frames set it from terminal info. When the flag is absent, reported speed
// at or below IdleMaxSpeedKmh (default 1 km/h, about 0) stands in for "the
// engine is on, or the truck is still reporting at rest." A known ignition
// of false is engine-off and does not raise an idle alert.
//
// Over-speed: the sample speed is the tracker's reported speed. When that
// reading is about 0, the speed is computed from the previous ping
// (distance / time). The limit (default 80 km/h) must hold for two
// consecutive samples so a single GPS spike does not alert. Computed speed
// is ignored when the gap is under 2 seconds or over 3 minutes.
package alertdetect

import (
	"math"
	"strconv"
	"time"

	"github.com/rhythm/truck-tracker/internal/models"
	"github.com/rhythm/truck-tracker/internal/tripdetect"
)

const (
	idleModeIgnition = "ignition"
	idleModeSpeed    = "speed"

	// minSpeedSampleGap and maxSpeedSampleGap bound computed speed.
	// A sub-2s gap is a timestamp glitch; a gap over 3 minutes is not a
	// continuous run.
	minSpeedSampleGap = 2 * time.Second
	maxSpeedSampleGap = 3 * time.Minute
)

// Config is the idle and over-speed rule. Zero values use the defaults.
type Config struct {
	IdleRadiusM  float64
	IdleMin      time.Duration
	IdleMaxSpeed float64
	OverspeedKmh float64
}

func (c Config) normalized() Config {
	if c.IdleRadiusM <= 0 {
		c.IdleRadiusM = 50
	}
	if c.IdleMin <= 0 {
		c.IdleMin = 10 * time.Minute
	}
	if c.IdleMaxSpeed <= 0 {
		c.IdleMaxSpeed = 1
	}
	if c.OverspeedKmh <= 0 {
		c.OverspeedKmh = 80
	}
	return c
}

// Point is one fix in receive order.
type Point struct {
	Lat, Lng, SpeedKmh float64
	At                 time.Time
	Ignition           bool
	IgnitionKnown      bool
}

// Event is a new alert. DedupeKey is stable for the episode, so a replay
// inserts the same row instead of a second one.
type Event struct {
	Type      string
	At        time.Time
	DedupeKey string
	Details   models.AlertDetails
}

// IdleCursor is the open idle dwell, if the truck is still sitting.
type IdleCursor struct {
	Since   time.Time
	Lat     float64
	Lng     float64
	Mode    string
	Alerted bool
}

// OverCursor is the open over-speed run. Count is how many consecutive
// samples have been over the limit. Alerted is set once Count reaches 2.
type OverCursor struct {
	Since   time.Time
	Count   int
	Alerted bool
}

// Snapshot is the per-truck cursor persisted between pings and restarts.
type Snapshot struct {
	Inside map[string]bool
	Idle   *IdleCursor
	Over   *OverCursor
}

// Tracker is the per-truck alert state. Add is incremental: one ping in,
// zero or more new events out.
type Tracker struct {
	cfg    Config
	fences []models.Geofence
	inside map[string]bool
	idle   *IdleCursor
	over   *OverCursor
	prev   *Point
}

// NewTracker starts with no memory of the truck. The first ping only
// records which fences it is already inside; it does not alert.
func NewTracker(cfg Config) *Tracker {
	return &Tracker{cfg: cfg.normalized(), inside: map[string]bool{}}
}

// Restore continues a truck from a saved cursor.
func Restore(cfg Config, fences []models.Geofence, snap Snapshot) *Tracker {
	tr := NewTracker(cfg)
	tr.SetFences(fences)
	for id, in := range snap.Inside {
		tr.inside[id] = in
	}
	tr.SetFences(fences) // drop presence for fences the owner no longer has
	if snap.Idle != nil {
		c := *snap.Idle
		tr.idle = &c
	}
	if snap.Over != nil {
		c := *snap.Over
		tr.over = &c
	}
	return tr
}

// SetFences replaces the circles that apply to this truck. Presence for a
// removed fence is forgotten. A fence that was not in the previous set is
// unseen until the next ping, which only records a baseline.
func (t *Tracker) SetFences(fences []models.Geofence) {
	if t == nil {
		return
	}
	t.fences = append([]models.Geofence(nil), fences...)
	keep := make(map[string]struct{}, len(fences))
	for _, f := range fences {
		if f.ID != "" {
			keep[f.ID] = struct{}{}
		}
	}
	for id := range t.inside {
		if _, ok := keep[id]; !ok {
			delete(t.inside, id)
		}
	}
}

// Snapshot copies the cursor. The previous ping is not part of it; the
// first sample after a restart uses reported speed only.
func (t *Tracker) Snapshot() Snapshot {
	if t == nil {
		return Snapshot{}
	}
	inside := make(map[string]bool, len(t.inside))
	for id, in := range t.inside {
		inside[id] = in
	}
	var idle *IdleCursor
	if t.idle != nil {
		c := *t.idle
		idle = &c
	}
	var over *OverCursor
	if t.over != nil {
		c := *t.over
		over = &c
	}
	return Snapshot{Inside: inside, Idle: idle, Over: over}
}

// Add consumes one fix and returns the alerts that just started.
func (t *Tracker) Add(p Point) []Event {
	if t == nil || !validPoint(p) {
		return nil
	}
	p.At = trunc(p.At)
	var out []Event
	out = append(out, t.stepFences(p)...)
	if ev, ok := t.stepIdle(p); ok {
		out = append(out, ev)
	}
	if ev, ok := t.stepOver(p); ok {
		out = append(out, ev)
	}
	prev := p
	t.prev = &prev
	return out
}

func (t *Tracker) stepFences(p Point) []Event {
	var out []Event
	for _, f := range t.fences {
		if f.ID == "" || f.RadiusM <= 0 {
			continue
		}
		in := tripdetect.DistanceMeters(p.Lat, p.Lng, f.Lat, f.Lng) <= f.RadiusM
		was, seen := t.inside[f.ID]
		t.inside[f.ID] = in
		if !seen || was == in {
			continue
		}
		typ := models.AlertGeofenceEnter
		if !in {
			typ = models.AlertGeofenceExit
		}
		out = append(out, Event{
			Type:      typ,
			At:        p.At,
			DedupeKey: typ + ":" + f.ID + ":" + dedupeTime(p.At),
			Details: models.AlertDetails{
				GeofenceID:   f.ID,
				GeofenceName: f.Name,
				Lat:          p.Lat,
				Lng:          p.Lng,
				RadiusM:      f.RadiusM,
			},
		})
	}
	return out
}

func (t *Tracker) stepIdle(p Point) (Event, bool) {
	mode, active := idleMode(p, t.cfg.IdleMaxSpeed)
	if t.idle != nil {
		moved := tripdetect.DistanceMeters(t.idle.Lat, t.idle.Lng, p.Lat, p.Lng) > t.cfg.IdleRadiusM
		if !active || moved || mode != t.idle.Mode {
			t.idle = nil
		}
	}
	if t.idle == nil {
		if !active {
			return Event{}, false
		}
		t.idle = &IdleCursor{Since: p.At, Lat: p.Lat, Lng: p.Lng, Mode: mode}
		return Event{}, false
	}
	if t.idle.Alerted || p.At.Sub(t.idle.Since) < t.cfg.IdleMin {
		return Event{}, false
	}
	t.idle.Alerted = true
	return Event{
		Type:      models.AlertIdle,
		At:        p.At,
		DedupeKey: "idle:" + dedupeTime(t.idle.Since),
		Details: models.AlertDetails{
			Lat:           t.idle.Lat,
			Lng:           t.idle.Lng,
			RadiusM:       t.cfg.IdleRadiusM,
			DurationSec:   int64(p.At.Sub(t.idle.Since).Seconds()),
			SpeedFallback: t.idle.Mode == idleModeSpeed,
		},
	}, true
}

func (t *Tracker) stepOver(p Point) (Event, bool) {
	speed := t.sampleSpeed(p)
	if speed <= t.cfg.OverspeedKmh {
		t.over = nil
		return Event{}, false
	}
	if t.over == nil {
		t.over = &OverCursor{Since: p.At, Count: 1}
		return Event{}, false
	}
	t.over.Count++
	if t.over.Alerted || t.over.Count < 2 {
		return Event{}, false
	}
	t.over.Alerted = true
	return Event{
		Type:      models.AlertOverspeed,
		At:        p.At,
		DedupeKey: "overspeed:" + dedupeTime(t.over.Since),
		Details: models.AlertDetails{
			Lat:      p.Lat,
			Lng:      p.Lng,
			SpeedKmh: round1(speed),
			LimitKmh: t.cfg.OverspeedKmh,
		},
	}, true
}

// sampleSpeed prefers the tracker's reported speed. A reading at or below
// the idle "about 0" cutoff is treated as missing, and the speed is the
// distance from the previous ping. A reported speed above that cutoff is
// trusted, so a position jump with a low reported speed stays a spike.
func (t *Tracker) sampleSpeed(p Point) float64 {
	reported := nonNeg(p.SpeedKmh)
	if t.prev == nil || reported > t.cfg.IdleMaxSpeed {
		return reported
	}
	dt := p.At.Sub(t.prev.At)
	if dt < minSpeedSampleGap || dt > maxSpeedSampleGap {
		return reported
	}
	dist := tripdetect.DistanceMeters(t.prev.Lat, t.prev.Lng, p.Lat, p.Lng)
	computed := dist / dt.Seconds() * 3.6
	if math.IsNaN(computed) || math.IsInf(computed, 0) || computed < 0 {
		return reported
	}
	return computed
}

func idleMode(p Point, maxSpeed float64) (string, bool) {
	if p.IgnitionKnown {
		if p.Ignition {
			return idleModeIgnition, true
		}
		return "", false
	}
	if nonNeg(p.SpeedKmh) <= maxSpeed {
		return idleModeSpeed, true
	}
	return "", false
}

func validPoint(p Point) bool {
	if p.At.IsZero() || math.IsNaN(p.Lat) || math.IsNaN(p.Lng) || math.IsInf(p.Lat, 0) || math.IsInf(p.Lng, 0) {
		return false
	}
	return math.Abs(p.Lat) <= 90 && math.Abs(p.Lng) <= 180
}

func trunc(t time.Time) time.Time {
	if t.IsZero() {
		return t
	}
	return t.UTC().Truncate(time.Microsecond)
}

func dedupeTime(t time.Time) string {
	return strconv.FormatInt(t.UTC().UnixMicro(), 10)
}

func nonNeg(v float64) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) || v < 0 {
		return 0
	}
	return v
}

func round1(v float64) float64 {
	return math.Round(v*10) / 10
}
