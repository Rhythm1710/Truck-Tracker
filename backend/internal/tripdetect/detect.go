// Package tripdetect turns a truck's location fixes into stops and trips.
//
// A stop is a dwell: every fix in the run stays within RadiusMeters of the
// run's centroid for at least MinDuration. GPS wander while parked stays one
// stop, because those fixes still share a centroid. A fix that no longer fits
// closes the stop.
//
// A trip is the movement outside those dwells. It starts at the first fix
// after the previous stop (or the first fix of the trace) and ends at the
// first fix of the next stop. If the trace ends while the truck is still
// moving, the trip stays open and ends at the latest fix.
package tripdetect

import (
	"math"
	"sort"
	"time"

	"github.com/rhythm/truck-tracker/internal/models"
)

const (
	// DefaultRadiusMeters is the dwell radius when config is unset.
	DefaultRadiusMeters = 50
	// DefaultMinDuration is how long a dwell must last to become a stop.
	DefaultMinDuration = 5 * time.Minute

	earthRadiusM = 6371000.0
	// radiusSlopM absorbs sub-meter haversine noise on an exact boundary.
	radiusSlopM = 0.05
	// minTripMeters ignores a one-fix wobble that never actually moved.
	minTripMeters = 1.0
)

// Config is the dwell rule. Zero values use the defaults above.
type Config struct {
	RadiusMeters float64
	MinDuration  time.Duration
}

func (c Config) normalized() Config {
	if c.RadiusMeters <= 0 {
		c.RadiusMeters = DefaultRadiusMeters
	}
	if c.MinDuration <= 0 {
		c.MinDuration = DefaultMinDuration
	}
	return c
}

// Point is one fix in receive order. SpeedKmh is the tracker's reported speed.
type Point struct {
	Lat, Lng, SpeedKmh float64
	At                 time.Time
}

// Result is every stop and trip in the input, open segments included.
type Result struct {
	Stops []models.Stop
	Trips []models.Trip
}

// Detect segments a batch of fixes. Input order does not matter.
func Detect(points []Point, cfg Config) Result {
	res, _ := DetectTracked(points, cfg)
	return res
}

// DetectTracked segments fixes and returns the tracker positioned at the
// end of the batch, ready for the next live fix.
func DetectTracked(points []Point, cfg Config) (Result, *Tracker) {
	cfg = cfg.normalized()
	pts := append([]Point(nil), points...)
	sort.SliceStable(pts, func(i, j int) bool {
		return pts[i].At.Before(pts[j].At)
	})
	tr := newTracker(cfg)
	var res Result
	for _, p := range pts {
		d := tr.Add(p)
		res.Stops = mergeStops(res.Stops, d.Stops)
		res.Trips = mergeTrips(res.Trips, d.Trips)
	}
	return res, tr
}

// PointFromPosition uses the server receive time. Tracker clocks drift, so
// dwell duration is measured by when we saw the fix.
func PointFromPosition(p models.Position) (Point, bool) {
	at := p.RecvAt
	if at.IsZero() {
		at = p.DeviceAt
	}
	pt := Point{Lat: p.Lat, Lng: p.Lng, SpeedKmh: p.SpeedKmh, At: trunc(at)}
	if !validPoint(pt) {
		return Point{}, false
	}
	return pt, true
}

// Tracker is the per-truck dwell state. Add is incremental and matches Detect
// on the same ordered fixes.
type Tracker struct {
	cfg     Config
	cluster []Point
	trip    *tripAcc
}

func newTracker(cfg Config) *Tracker {
	return &Tracker{cfg: cfg.normalized()}
}

// Add consumes one fix and returns the segments that changed: a stop or trip
// that just closed, plus the segment that is still open.
func (t *Tracker) Add(p Point) Result {
	if t == nil || !validPoint(p) {
		return Result{}
	}
	p.At = trunc(p.At)
	var res Result
	switch {
	case len(t.cluster) == 0:
		t.cluster = []Point{p}
	case canJoin(t.cluster, p, t.cfg.RadiusMeters):
		t.cluster = append(t.cluster, p)
		// The dwell just became (or still is) a real stop. Close the trip
		// at the arrival fix once; later parked fixes only extend the stop.
		if t.confirmed() && t.trip != nil {
			finished := addTripPoint(t.trip.clone(), t.cluster[0])
			if finished.meaningful() {
				res.Trips = append(res.Trips, finished.snapshot(false))
			}
			t.trip = nil
		}
	default:
		res.Stops, res.Trips = t.breakCluster()
		t.cluster = []Point{p}
	}
	if s, ok := t.openStop(); ok {
		res.Stops = append(res.Stops, s)
	}
	if tr, ok := t.previewOpenTrip(); ok {
		res.Trips = append(res.Trips, tr)
	}
	return res
}

// breakCluster ends the current dwell. A long enough dwell is a closed stop.
// A shorter one is folded into the trip (a traffic light, not a stop).
func (t *Tracker) breakCluster() (stops []models.Stop, trips []models.Trip) {
	if len(t.cluster) == 0 {
		return nil, nil
	}
	if t.confirmed() {
		stops = append(stops, stopFrom(t.cluster, false))
		t.trip = nil
	} else {
		for _, p := range t.cluster {
			t.trip = addTripPoint(t.trip, p)
		}
	}
	t.cluster = nil
	return stops, trips
}

func (t *Tracker) confirmed() bool {
	if len(t.cluster) < 1 {
		return false
	}
	return t.cluster[len(t.cluster)-1].At.Sub(t.cluster[0].At) >= t.cfg.MinDuration
}

func (t *Tracker) openStop() (models.Stop, bool) {
	if !t.confirmed() {
		return models.Stop{}, false
	}
	return stopFrom(t.cluster, true), true
}

// previewOpenTrip shows the in-progress trip, including the latest fix that
// is still sitting in an unconfirmed dwell. It does not change tracker state,
// so a dwell that later confirms can still close the trip at the arrival fix.
func (t *Tracker) previewOpenTrip() (models.Trip, bool) {
	if t.confirmed() || t.trip == nil || !t.trip.has {
		return models.Trip{}, false
	}
	acc := t.trip.clone()
	for _, p := range t.cluster {
		acc = addTripPoint(acc, p)
	}
	if acc == nil || !acc.meaningful() {
		return models.Trip{}, false
	}
	return acc.snapshot(true), true
}

// canJoin reports whether p still fits in a circle of radius r around the
// centroid of the dwell. Parked GPS jitter stays inside; a real departure
// does not, because the whole set must fit, not only the newest fix.
func canJoin(cluster []Point, p Point, radius float64) bool {
	limit := radius + radiusSlopM
	n := float64(len(cluster) + 1)
	sumLat := p.Lat
	sumLng := p.Lng
	for _, q := range cluster {
		sumLat += q.Lat
		sumLng += q.Lng
	}
	cLat, cLng := sumLat/n, sumLng/n
	if haversine(cLat, cLng, p.Lat, p.Lng) > limit {
		return false
	}
	for _, q := range cluster {
		if haversine(cLat, cLng, q.Lat, q.Lng) > limit {
			return false
		}
	}
	return true
}

func stopFrom(cluster []Point, open bool) models.Stop {
	var sumLat, sumLng float64
	for _, p := range cluster {
		sumLat += p.Lat
		sumLng += p.Lng
	}
	n := float64(len(cluster))
	last := cluster[len(cluster)-1]
	return finalizeStop(models.Stop{
		Start: cluster[0].At,
		End:   last.At,
		Lat:   sumLat / n,
		Lng:   sumLng / n,
		Open:  open,
	})
}

type tripAcc struct {
	start    Point
	last     Point
	distance float64
	maxSpeed float64
	has      bool
}

func addTripPoint(t *tripAcc, p Point) *tripAcc {
	if t == nil || !t.has {
		return &tripAcc{start: p, last: p, maxSpeed: nonNeg(p.SpeedKmh), has: true}
	}
	if p.At.Equal(t.last.At) && p.Lat == t.last.Lat && p.Lng == t.last.Lng {
		if s := nonNeg(p.SpeedKmh); s > t.maxSpeed {
			t.maxSpeed = s
		}
		return t
	}
	t.distance += haversine(t.last.Lat, t.last.Lng, p.Lat, p.Lng)
	if s := nonNeg(p.SpeedKmh); s > t.maxSpeed {
		t.maxSpeed = s
	}
	t.last = p
	return t
}

func (t *tripAcc) clone() *tripAcc {
	if t == nil {
		return nil
	}
	c := *t
	return &c
}

func (t *tripAcc) meaningful() bool {
	return t != nil && t.has && t.distance >= minTripMeters
}

func (t *tripAcc) snapshot(open bool) models.Trip {
	return finalizeTrip(models.Trip{
		Start:       t.start.At,
		End:         t.last.At,
		StartLat:    t.start.Lat,
		StartLng:    t.start.Lng,
		EndLat:      t.last.Lat,
		EndLng:      t.last.Lng,
		DistanceM:   t.distance,
		MaxSpeedKmh: t.maxSpeed,
		Open:        open,
	})
}

func finalizeStop(s models.Stop) models.Stop {
	s.Start = trunc(s.Start)
	s.End = trunc(s.End)
	if s.End.Before(s.Start) {
		s.DurationSec = 0
		return s
	}
	s.DurationSec = int64(s.End.Sub(s.Start).Seconds())
	return s
}

func finalizeTrip(tr models.Trip) models.Trip {
	tr.Start = trunc(tr.Start)
	tr.End = trunc(tr.End)
	if tr.End.After(tr.Start) {
		tr.DurationSec = int64(tr.End.Sub(tr.Start).Seconds())
	}
	if tr.DurationSec > 0 {
		tr.AvgSpeedKmh = (tr.DistanceM / float64(tr.DurationSec)) * 3.6
	}
	return tr
}

func mergeStops(dst, src []models.Stop) []models.Stop {
	for _, s := range src {
		replaced := false
		for i := range dst {
			if dst[i].Start.Equal(s.Start) {
				dst[i] = s
				replaced = true
				break
			}
		}
		if !replaced {
			dst = append(dst, s)
		}
	}
	return dst
}

func mergeTrips(dst, src []models.Trip) []models.Trip {
	for _, s := range src {
		replaced := false
		for i := range dst {
			if dst[i].Start.Equal(s.Start) {
				dst[i] = s
				replaced = true
				break
			}
		}
		if !replaced {
			dst = append(dst, s)
		}
	}
	return dst
}

func trunc(t time.Time) time.Time {
	if t.IsZero() {
		return t
	}
	return t.UTC().Truncate(time.Microsecond)
}

func validPoint(p Point) bool {
	if p.At.IsZero() || math.IsNaN(p.Lat) || math.IsNaN(p.Lng) || math.IsInf(p.Lat, 0) || math.IsInf(p.Lng, 0) {
		return false
	}
	return math.Abs(p.Lat) <= 90 && math.Abs(p.Lng) <= 180
}

func nonNeg(v float64) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) || v < 0 {
		return 0
	}
	return v
}

// DistanceMeters is the great-circle distance in meters. Alert checks use
// the same earth radius as stop and trip detection.
func DistanceMeters(lat1, lng1, lat2, lng2 float64) float64 {
	return haversine(lat1, lng1, lat2, lng2)
}

func haversine(lat1, lng1, lat2, lng2 float64) float64 {
	φ1 := lat1 * math.Pi / 180
	φ2 := lat2 * math.Pi / 180
	dφ := (lat2 - lat1) * math.Pi / 180
	dλ := (lng2 - lng1) * math.Pi / 180
	a := math.Sin(dφ/2)*math.Sin(dφ/2) + math.Cos(φ1)*math.Cos(φ2)*math.Sin(dλ/2)*math.Sin(dλ/2)
	if a > 1 {
		a = 1
	}
	return 2 * earthRadiusM * math.Asin(math.Sqrt(a))
}

// destination returns the point distM meters from lat/lng along bearingDeg
// (0 = north). Tests use it to build fixtures with the same earth radius.
func destination(lat, lng, bearingDeg, distM float64) (float64, float64) {
	δ := distM / earthRadiusM
	θ := bearingDeg * math.Pi / 180
	φ1 := lat * math.Pi / 180
	λ1 := lng * math.Pi / 180
	φ2 := math.Asin(math.Sin(φ1)*math.Cos(δ) + math.Cos(φ1)*math.Sin(δ)*math.Cos(θ))
	λ2 := λ1 + math.Atan2(math.Sin(θ)*math.Sin(δ)*math.Cos(φ1), math.Cos(δ)-math.Sin(φ1)*math.Sin(φ2))
	return φ2 * 180 / math.Pi, λ2 * 180 / math.Pi
}
