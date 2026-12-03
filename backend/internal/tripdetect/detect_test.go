package tripdetect

import (
	"math"
	"testing"
	"time"
)

func testCfg() Config {
	return Config{RadiusMeters: 50, MinDuration: 5 * time.Minute}
}

func baseTime() time.Time {
	return time.Date(2026, 6, 1, 8, 0, 0, 0, time.UTC)
}

func TestSparseFixes(t *testing.T) {
	cfg := testCfg()
	if res := Detect(nil, cfg); len(res.Stops) != 0 || len(res.Trips) != 0 {
		t.Fatalf("empty: %+v", res)
	}
	one := Detect([]Point{{Lat: 28.6, Lng: 77.2, At: baseTime()}}, cfg)
	if len(one.Stops) != 0 || len(one.Trips) != 0 {
		t.Fatalf("single fix: %+v", one)
	}
}

func TestStopDurationThreshold(t *testing.T) {
	cfg := testCfg()
	start := baseTime()
	at := func(d time.Duration) Result {
		return Detect([]Point{
			{Lat: 28.6, Lng: 77.2, At: start},
			{Lat: 28.6, Lng: 77.2, At: start.Add(d)},
		}, cfg)
	}

	short := at(5*time.Minute - time.Second)
	if len(short.Stops) != 0 || len(short.Trips) != 0 {
		t.Fatalf("under 5 min: stops=%d trips=%d", len(short.Stops), len(short.Trips))
	}

	exact := at(5 * time.Minute)
	if len(exact.Stops) != 1 {
		t.Fatalf("at 5 min: stops=%d", len(exact.Stops))
	}
	if !exact.Stops[0].Open {
		t.Fatal("dwell that has not been left should stay open")
	}
	if exact.Stops[0].DurationSec != 300 {
		t.Fatalf("durationSec = %d, want 300", exact.Stops[0].DurationSec)
	}
	if len(exact.Trips) != 0 {
		t.Fatalf("parked fixes produced a trip: %+v", exact.Trips)
	}
	if exact.Stops[0].Lat != 28.6 || exact.Stops[0].Lng != 77.2 {
		t.Fatalf("stop location = %v,%v", exact.Stops[0].Lat, exact.Stops[0].Lng)
	}
}

func TestCanJoinRadiusBoundary(t *testing.T) {
	start := baseTime()
	anchor := Point{Lat: 28.6, Lng: 77.2, At: start}
	// Two fixes 100 m apart share a centroid 50 m from each, so they fit
	// in the default radius. 130 m does not.
	inLat, inLng := destination(anchor.Lat, anchor.Lng, 0, 100)
	inside := Point{Lat: inLat, Lng: inLng, At: start.Add(time.Minute)}
	if !canJoin([]Point{anchor}, inside, 50) {
		sep := haversine(anchor.Lat, anchor.Lng, inside.Lat, inside.Lng)
		t.Fatalf("100 m pair should fit in a 50 m radius (separation %.2f m)", sep)
	}
	outLat, outLng := destination(anchor.Lat, anchor.Lng, 0, 130)
	outside := Point{Lat: outLat, Lng: outLng, At: start.Add(time.Minute)}
	if canJoin([]Point{anchor}, outside, 50) {
		t.Fatal("130 m pair should fall outside a 50 m radius")
	}
}

func TestFixOutsideRadiusEndsStop(t *testing.T) {
	start := baseTime()
	var pts []Point
	for m := 0; m <= 10; m++ {
		pts = append(pts, Point{Lat: 28.6, Lng: 77.2, At: start.Add(time.Duration(m) * time.Minute)})
	}
	farLat, farLng := destination(28.6, 77.2, 0, 200)
	leftAt := start.Add(11 * time.Minute)
	pts = append(pts, Point{Lat: farLat, Lng: farLng, SpeedKmh: 30, At: leftAt})

	res := Detect(pts, testCfg())
	if len(res.Stops) != 1 {
		t.Fatalf("stops = %d, want 1", len(res.Stops))
	}
	stop := res.Stops[0]
	if stop.Open {
		t.Fatal("a fix outside the radius should close the stop")
	}
	wantEnd := start.Add(10 * time.Minute)
	if !stop.End.Equal(wantEnd) {
		t.Fatalf("stop ended at %s, want last inside fix %s", stop.End, wantEnd)
	}
	if len(res.Trips) != 0 {
		t.Fatalf("one departure fix is not a trip yet: %+v", res.Trips)
	}
}

func TestGPSJitterWhileParkedIsOneStop(t *testing.T) {
	start := baseTime()
	const centerLat, centerLng = 28.6139, 77.2090
	// Offsets stay inside a ~30 m cloud, well within the 50 m dwell radius,
	// and reported speed wobbles the way a parked tracker does.
	offsets := [][2]float64{
		{0, 0}, {18, -12}, {-20, 8}, {6, 22}, {-16, -14},
		{22, 4}, {-8, 18}, {12, -20}, {-22, -6}, {10, 10},
	}
	var pts []Point
	for i := 0; i < 40; i++ {
		o := offsets[i%len(offsets)]
		lat, lng := destination(centerLat, centerLng, 0, o[0])
		lat, lng = destination(lat, lng, 90, o[1])
		pts = append(pts, Point{
			Lat: lat, Lng: lng,
			SpeedKmh: float64(i % 4),
			At:       start.Add(time.Duration(i) * 30 * time.Second),
		})
	}

	res := Detect(pts, testCfg())
	if len(res.Stops) != 1 {
		t.Fatalf("stops = %d, want 1 (jitter must not split the dwell)", len(res.Stops))
	}
	if len(res.Trips) != 0 {
		t.Fatalf("jitter created %d trips", len(res.Trips))
	}
	stop := res.Stops[0]
	if !stop.Open {
		t.Fatal("truck is still parked")
	}
	if stop.End.Sub(stop.Start) < 19*time.Minute {
		t.Fatalf("stop duration %s, want about 20 min", stop.End.Sub(stop.Start))
	}
	if d := haversine(centerLat, centerLng, stop.Lat, stop.Lng); d > 15 {
		t.Fatalf("stop centroid is %.1f m from the park spot", d)
	}
}

func TestTripBetweenStops(t *testing.T) {
	pts, moves := parkDrivePark()
	res := Detect(pts, testCfg())

	if len(res.Stops) != 2 {
		t.Fatalf("stops = %d, want 2", len(res.Stops))
	}
	if res.Stops[0].Open {
		t.Fatal("first stop should be closed by the departure")
	}
	if !res.Stops[1].Open {
		t.Fatal("second stop is still in progress")
	}
	if len(res.Trips) != 1 {
		t.Fatalf("trips = %d, want 1", len(res.Trips))
	}
	tr := res.Trips[0]
	if tr.Open {
		t.Fatal("the stop at the destination should close the trip")
	}
	if !tr.Start.Equal(moves[0].At) {
		t.Fatalf("trip start %s, want first moving fix %s", tr.Start, moves[0].At)
	}
	if !tr.End.Equal(moves[len(moves)-1].At) {
		t.Fatalf("trip end %s, want arrival %s", tr.End, moves[len(moves)-1].At)
	}
	if tr.StartLat != moves[0].Lat || tr.EndLat != moves[len(moves)-1].Lat {
		t.Fatalf("trip endpoints = (%v → %v), want the drive fixes", tr.StartLat, tr.EndLat)
	}
	wantDist := 0.0
	for i := 1; i < len(moves); i++ {
		wantDist += haversine(moves[i-1].Lat, moves[i-1].Lng, moves[i].Lat, moves[i].Lng)
	}
	if math.Abs(tr.DistanceM-wantDist) > 1 {
		t.Fatalf("distance = %.1f m, want %.1f m", tr.DistanceM, wantDist)
	}
	if tr.MaxSpeedKmh != 70 {
		t.Fatalf("max speed = %v, want 70", tr.MaxSpeedKmh)
	}
	if tr.DurationSec != 180 {
		t.Fatalf("durationSec = %d, want 180", tr.DurationSec)
	}
	wantAvg := (tr.DistanceM / float64(tr.DurationSec)) * 3.6
	if math.Abs(tr.AvgSpeedKmh-wantAvg) > 0.01 {
		t.Fatalf("avg speed = %v, want %v", tr.AvgSpeedKmh, wantAvg)
	}
}

func TestTripEndsWithoutFinalStop(t *testing.T) {
	cfg := testCfg()
	start := baseTime()
	lat, lng := 28.6, 77.2

	t.Run("movement only", func(t *testing.T) {
		var pts []Point
		for i := 0; i < 6; i++ {
			la, ln := destination(lat, lng, 0, float64(i)*400)
			pts = append(pts, Point{Lat: la, Lng: ln, SpeedKmh: 48, At: start.Add(time.Duration(i) * time.Minute)})
		}
		res := Detect(pts, cfg)
		if len(res.Stops) != 0 {
			t.Fatalf("stops = %d", len(res.Stops))
		}
		if len(res.Trips) != 1 {
			t.Fatalf("trips = %d, want 1", len(res.Trips))
		}
		tr := res.Trips[0]
		if !tr.Open {
			t.Fatal("a drive with no following stop stays an open trip")
		}
		last := pts[len(pts)-1]
		if !tr.End.Equal(trunc(last.At)) || tr.EndLat != last.Lat || tr.EndLng != last.Lng {
			t.Fatalf("trip end = %s (%v,%v), want last fix", tr.End, tr.EndLat, tr.EndLng)
		}
		if tr.DistanceM < 1500 {
			t.Fatalf("distance = %.0f m, want the whole drive", tr.DistanceM)
		}
	})

	t.Run("after a stop", func(t *testing.T) {
		var pts []Point
		for m := 0; m <= 8; m++ {
			pts = append(pts, Point{Lat: lat, Lng: lng, At: start.Add(time.Duration(m) * time.Minute)})
		}
		for i := 1; i <= 4; i++ {
			la, ln := destination(lat, lng, 0, float64(i)*400)
			pts = append(pts, Point{Lat: la, Lng: ln, SpeedKmh: 36, At: start.Add(time.Duration(8+i) * time.Minute)})
		}
		res := Detect(pts, cfg)
		if len(res.Stops) != 1 || res.Stops[0].Open {
			t.Fatalf("want one closed stop, got %+v", res.Stops)
		}
		if len(res.Trips) != 1 || !res.Trips[0].Open {
			t.Fatalf("want one open trailing trip, got %+v", res.Trips)
		}
		last := pts[len(pts)-1]
		if !res.Trips[0].End.Equal(trunc(last.At)) || res.Trips[0].EndLat != last.Lat {
			t.Fatalf("trailing trip should end at the last fix, got %s", res.Trips[0].End)
		}
	})
}

func TestShortPauseDoesNotSplitTrip(t *testing.T) {
	start := baseTime()
	lat, lng := 28.6, 77.2
	p := func(mins int, north, east, speed float64) Point {
		la, ln := destination(lat, lng, 0, north)
		la, ln = destination(la, ln, 90, east)
		return Point{Lat: la, Lng: ln, SpeedKmh: speed, At: start.Add(time.Duration(mins) * time.Minute)}
	}
	pts := []Point{
		p(0, 0, 0, 40),
		p(1, 800, 0, 50),
		p(2, 800, 10, 0), // two minutes of GPS sit, still one dwell under the minimum
		p(3, 800, 5, 0),
		p(4, 1600, 0, 45),
		p(5, 2400, 0, 55),
	}
	res := Detect(pts, testCfg())
	if len(res.Stops) != 0 {
		t.Fatalf("a 2 min pause should not be a stop: %+v", res.Stops)
	}
	if len(res.Trips) != 1 {
		t.Fatalf("trips = %d, want 1", len(res.Trips))
	}
	if !res.Trips[0].Open {
		t.Fatal("the drive has not reached a stop")
	}
	if res.Trips[0].DistanceM < 2000 {
		t.Fatalf("distance = %.0f m, pause should stay inside the one trip", res.Trips[0].DistanceM)
	}
	if res.Trips[0].MaxSpeedKmh != 55 {
		t.Fatalf("max speed = %v, want 55", res.Trips[0].MaxSpeedKmh)
	}
}

func TestDetectIgnoresInputOrder(t *testing.T) {
	pts, _ := parkDrivePark()
	forward := Detect(pts, testCfg())
	rev := append([]Point(nil), pts...)
	for i, j := 0, len(rev)-1; i < j; i, j = i+1, j-1 {
		rev[i], rev[j] = rev[j], rev[i]
	}
	backward := Detect(rev, testCfg())
	if len(forward.Trips) != 1 || len(backward.Trips) != 1 {
		t.Fatalf("trips forward=%d backward=%d", len(forward.Trips), len(backward.Trips))
	}
	if !forward.Trips[0].Start.Equal(backward.Trips[0].Start) || !forward.Trips[0].End.Equal(backward.Trips[0].End) {
		t.Fatal("shuffled fixes changed the trip window")
	}
	if math.Abs(forward.Trips[0].DistanceM-backward.Trips[0].DistanceM) > 0.01 {
		t.Fatal("shuffled fixes changed the trip distance")
	}
}

func TestTrackerDeltasMatchDetect(t *testing.T) {
	pts, _ := parkDrivePark()
	want := Detect(pts, testCfg())
	tr := newTracker(testCfg())
	var got Result
	for _, p := range pts {
		d := tr.Add(p)
		got.Stops = mergeStops(got.Stops, d.Stops)
		got.Trips = mergeTrips(got.Trips, d.Trips)
	}
	if len(got.Stops) != len(want.Stops) || len(got.Trips) != len(want.Trips) {
		t.Fatalf("tracker stops=%d trips=%d, detect stops=%d trips=%d", len(got.Stops), len(got.Trips), len(want.Stops), len(want.Trips))
	}
	for i := range want.Trips {
		if got.Trips[i].Open != want.Trips[i].Open || !got.Trips[i].Start.Equal(want.Trips[i].Start) || !got.Trips[i].End.Equal(want.Trips[i].End) {
			t.Fatalf("trip %d tracker=%+v detect=%+v", i, got.Trips[i], want.Trips[i])
		}
		if math.Abs(got.Trips[i].DistanceM-want.Trips[i].DistanceM) > 0.01 {
			t.Fatalf("trip distance tracker=%v detect=%v", got.Trips[i].DistanceM, want.Trips[i].DistanceM)
		}
	}
	for i := range want.Stops {
		if got.Stops[i].Open != want.Stops[i].Open || !got.Stops[i].Start.Equal(want.Stops[i].Start) || !got.Stops[i].End.Equal(want.Stops[i].End) {
			t.Fatalf("stop %d tracker=%+v detect=%+v", i, got.Stops[i], want.Stops[i])
		}
	}
}

// parkDrivePark is a 10 min park, a 500 m/min drive, then a 10 min park.
// The drive fixes are returned so tests can assert endpoints.
func parkDrivePark() (all, moves []Point) {
	start := baseTime()
	lat, lng := 28.6, 77.2
	for m := 0; m <= 10; m++ {
		all = append(all, Point{Lat: lat, Lng: lng, At: start.Add(time.Duration(m) * time.Minute)})
	}
	speeds := []float64{40, 55, 70, 60}
	for i, sp := range speeds {
		la, ln := destination(lat, lng, 0, float64(i+1)*500)
		p := Point{Lat: la, Lng: ln, SpeedKmh: sp, At: start.Add(time.Duration(11+i) * time.Minute)}
		moves = append(moves, p)
		all = append(all, p)
	}
	parkLat, parkLng := moves[len(moves)-1].Lat, moves[len(moves)-1].Lng
	for m := 0; m <= 10; m++ {
		all = append(all, Point{Lat: parkLat, Lng: parkLng, At: start.Add(time.Duration(15+m) * time.Minute)})
	}
	return all, moves
}
