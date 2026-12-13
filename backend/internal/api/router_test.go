package api

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/rhythm/truck-tracker/internal/auth"
	"github.com/rhythm/truck-tracker/internal/models"
	"github.com/rhythm/truck-tracker/internal/store"
)

func TestRouterOriginCheck(t *testing.T) {
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	h := NewRouter(Deps{
		Log: log,
		AllowedOrigins: []string{
			"https://trucktracker.rhythmarora.dev",
			"http://localhost:8081",
			"http://localhost:19006",
		},
	})

	tests := []struct {
		name       string
		origin     string
		wantStatus int
		wantACAO   string
	}{
		{
			name:       "allowed",
			origin:     "https://trucktracker.rhythmarora.dev",
			wantStatus: http.StatusOK,
			wantACAO:   "https://trucktracker.rhythmarora.dev",
		},
		{
			name:       "disallowed",
			origin:     "https://evil.example",
			wantStatus: http.StatusForbidden,
			wantACAO:   "",
		},
		{
			name:       "empty",
			origin:     "",
			wantStatus: http.StatusOK,
			wantACAO:   "",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
			if tt.origin != "" {
				req.Header.Set("Origin", tt.origin)
			}
			rr := httptest.NewRecorder()
			h.ServeHTTP(rr, req)
			if rr.Code != tt.wantStatus {
				t.Fatalf("status %d, want %d, body %s", rr.Code, tt.wantStatus, rr.Body.String())
			}
			if got := rr.Header().Get("Access-Control-Allow-Origin"); got != tt.wantACAO {
				t.Fatalf("Access-Control-Allow-Origin %q, want %q", got, tt.wantACAO)
			}
		})
	}
}

// fakeStore is the ownership stand-in for the trip, stop, and alert handlers.
// A device the caller does not own is ErrNotFound, same as the SQL.
type fakeStore struct {
	ownerOf    map[string]string
	trips      []models.Trip
	stops      []models.Stop
	tripCalls  []string
	stopCalls  []string
	alerts     []models.Alert
	alertCalls []string
	ackCalls   []string
	fences     []ownedFence
	fenceCalls []string
	createdFor []string
	created    []models.Geofence
}

type ownedFence struct {
	owner string
	g     models.Geofence
}

func (f *fakeStore) EnsureUserByPhone(context.Context, string) (string, error) {
	return "", nil
}
func (f *fakeStore) ListTrucks(context.Context, string) ([]models.TruckSummary, error) {
	return []models.TruckSummary{}, nil
}
func (f *fakeStore) GetTruck(context.Context, string, string) (models.TruckSummary, error) {
	return models.TruckSummary{}, store.ErrNotFound
}
func (f *fakeStore) ListPositionHistory(context.Context, string, string, time.Time, time.Time, int) ([]models.Position, error) {
	return []models.Position{}, nil
}

func (f *fakeStore) ListTrips(_ context.Context, ownerID, deviceID string, _, _ time.Time, _ int) ([]models.Trip, error) {
	f.tripCalls = append(f.tripCalls, ownerID)
	if f.ownerOf[deviceID] != ownerID {
		return nil, store.ErrNotFound
	}
	return append([]models.Trip{}, f.trips...), nil
}

func (f *fakeStore) ListStops(_ context.Context, ownerID, deviceID string, _, _ time.Time, _ int) ([]models.Stop, error) {
	f.stopCalls = append(f.stopCalls, ownerID)
	if f.ownerOf[deviceID] != ownerID {
		return nil, store.ErrNotFound
	}
	return append([]models.Stop{}, f.stops...), nil
}

func (f *fakeStore) ListAlerts(_ context.Context, ownerID string, _ int) ([]models.Alert, error) {
	f.alertCalls = append(f.alertCalls, ownerID)
	out := []models.Alert{}
	for _, a := range f.alerts {
		if f.ownerOf[a.DeviceID] == ownerID {
			out = append(out, a)
		}
	}
	return out, nil
}

func (f *fakeStore) AcknowledgeAlert(_ context.Context, ownerID, alertID string) (models.Alert, error) {
	f.ackCalls = append(f.ackCalls, ownerID)
	for i, a := range f.alerts {
		if a.ID != alertID {
			continue
		}
		if f.ownerOf[a.DeviceID] != ownerID {
			return models.Alert{}, store.ErrNotFound
		}
		a.Acknowledged = true
		f.alerts[i] = a
		return a, nil
	}
	return models.Alert{}, store.ErrNotFound
}

func (f *fakeStore) ListGeofences(_ context.Context, ownerID string) ([]models.Geofence, error) {
	f.fenceCalls = append(f.fenceCalls, ownerID)
	out := []models.Geofence{}
	for _, fce := range f.fences {
		if fce.owner == ownerID {
			out = append(out, fce.g)
		}
	}
	return out, nil
}

func (f *fakeStore) CreateGeofence(_ context.Context, ownerID string, in models.Geofence) (models.Geofence, error) {
	f.createdFor = append(f.createdFor, ownerID)
	f.created = append(f.created, in)
	in.ID = "fence-new"
	f.fences = append(f.fences, ownedFence{owner: ownerID, g: in})
	return in, nil
}

func (f *fakeStore) DeleteGeofence(_ context.Context, ownerID, geofenceID string) error {
	for i, fce := range f.fences {
		if fce.g.ID != geofenceID {
			continue
		}
		if fce.owner != ownerID {
			return store.ErrNotFound
		}
		f.fences = append(f.fences[:i], f.fences[i+1:]...)
		return nil
	}
	return store.ErrNotFound
}

func TestTripAndStopOwnership(t *testing.T) {
	secret := strings.Repeat("s", 32)
	ownerTok := mustToken(t, secret, "user-a")
	otherTok := mustToken(t, secret, "user-b")
	st := &fakeStore{
		ownerOf: map[string]string{"truck-1": "user-a"},
		trips: []models.Trip{{
			ID: "trip-owned-1", DeviceID: "truck-1",
			StartLat: 28.6, StartLng: 77.2, EndLat: 29.1, EndLng: 77.5,
			DistanceM: 4200, MaxSpeedKmh: 62, AvgSpeedKmh: 41,
		}},
		stops: []models.Stop{{
			ID: "stop-owned-1", DeviceID: "truck-1", Lat: 28.6, Lng: 77.2,
		}},
	}
	h := NewRouter(Deps{
		Store:          st,
		AppJWTSecret:   secret,
		Log:            slog.New(slog.NewTextHandler(io.Discard, nil)),
		AllowedOrigins: []string{"https://trucktracker.rhythmarora.dev"},
	})

	cases := []struct {
		name       string
		methodPath string
		token      string
		origin     string
		wantStatus int
		wantBody   string
		forbidBody string
		wantOwner  string
		calls      *[]string
	}{
		{
			name: "owner trips", methodPath: "/v1/trucks/truck-1/trips",
			token: ownerTok, wantStatus: http.StatusOK, wantBody: "trip-owned-1",
			wantOwner: "user-a", calls: &st.tripCalls,
		},
		{
			name: "owner stops", methodPath: "/v1/trucks/truck-1/stops",
			token: ownerTok, wantStatus: http.StatusOK, wantBody: "stop-owned-1",
			wantOwner: "user-a", calls: &st.stopCalls,
		},
		{
			name: "other user trips", methodPath: "/v1/trucks/truck-1/trips?owner=user-a",
			token: otherTok, wantStatus: http.StatusNotFound, forbidBody: "trip-owned-1",
			wantOwner: "user-b", calls: &st.tripCalls,
		},
		{
			name: "other user stops", methodPath: "/v1/trucks/truck-1/stops?owner=user-a",
			token: otherTok, wantStatus: http.StatusNotFound, forbidBody: "stop-owned-1",
			wantOwner: "user-b", calls: &st.stopCalls,
		},
		{
			name: "disallowed origin", methodPath: "/v1/trucks/truck-1/trips",
			token: ownerTok, origin: "https://evil.example", wantStatus: http.StatusForbidden,
		},
		{
			name: "allowed origin", methodPath: "/v1/trucks/truck-1/trips",
			token: ownerTok, origin: "https://trucktracker.rhythmarora.dev",
			wantStatus: http.StatusOK, wantBody: "trip-owned-1",
			wantOwner: "user-a", calls: &st.tripCalls,
		},
		{
			name: "missing token", methodPath: "/v1/trucks/truck-1/stops",
			wantStatus: http.StatusUnauthorized,
		},
		{
			name: "from after to", methodPath: "/v1/trucks/truck-1/trips?from=2026-06-02T00:00:00Z&to=2026-06-01T00:00:00Z",
			token: ownerTok, wantStatus: http.StatusBadRequest,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			before := 0
			if tc.calls != nil {
				before = len(*tc.calls)
			}
			req := httptest.NewRequest(http.MethodGet, tc.methodPath, nil)
			if tc.token != "" {
				req.Header.Set("Authorization", "Bearer "+tc.token)
			}
			if tc.origin != "" {
				req.Header.Set("Origin", tc.origin)
			}
			rr := httptest.NewRecorder()
			h.ServeHTTP(rr, req)
			if rr.Code != tc.wantStatus {
				t.Fatalf("status %d, want %d, body %s", rr.Code, tc.wantStatus, rr.Body.String())
			}
			body := rr.Body.String()
			if tc.wantBody != "" && !strings.Contains(body, tc.wantBody) {
				t.Fatalf("body %s missing %s", body, tc.wantBody)
			}
			if tc.forbidBody != "" && strings.Contains(body, tc.forbidBody) {
				t.Fatalf("body leaked %s: %s", tc.forbidBody, body)
			}
			if tc.calls != nil {
				got := *tc.calls
				if len(got) != before+1 {
					t.Fatalf("store calls %d, want %d", len(got), before+1)
				}
				if got[len(got)-1] != tc.wantOwner {
					t.Fatalf("store owner %q, want %q", got[len(got)-1], tc.wantOwner)
				}
			}
		})
	}

	// The 200 body is a JSON list, not an object wrapped around someone else's truck.
	req := httptest.NewRequest(http.MethodGet, "/v1/trucks/truck-1/trips", nil)
	req.Header.Set("Authorization", "Bearer "+ownerTok)
	rr := httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	var trips []models.Trip
	if err := json.Unmarshal(rr.Body.Bytes(), &trips); err != nil {
		t.Fatal(err)
	}
	if len(trips) != 1 || trips[0].ID != "trip-owned-1" || trips[0].DistanceM != 4200 {
		t.Fatalf("trips = %+v", trips)
	}
}

func TestAlertOwnership(t *testing.T) {
	secret := strings.Repeat("s", 32)
	ownerTok := mustToken(t, secret, "user-a")
	otherTok := mustToken(t, secret, "user-b")
	st := &fakeStore{
		ownerOf: map[string]string{"truck-1": "user-a", "truck-2": "user-b"},
		alerts: []models.Alert{
			{ID: "alert-a", DeviceID: "truck-1", Plate: "HR 01 A", Type: "idle", Details: []byte(`{"durationSec":600}`)},
			{ID: "alert-b", DeviceID: "truck-2", Plate: "PB 02 B", Type: "overspeed", Details: []byte(`{"speed":96}`)},
		},
		fences: []ownedFence{
			{owner: "user-a", g: models.Geofence{ID: "fence-a", Name: "Yard", Lat: 28.6, Lng: 77.2, RadiusM: 200}},
			{owner: "user-b", g: models.Geofence{ID: "fence-b", Name: "Secret", Lat: 30, Lng: 76, RadiusM: 100}},
		},
	}
	h := NewRouter(Deps{
		Store:          st,
		AppJWTSecret:   secret,
		Log:            slog.New(slog.NewTextHandler(io.Discard, nil)),
		AllowedOrigins: []string{"https://trucktracker.rhythmarora.dev"},
	})

	// Owner sees only their alert.
	req := httptest.NewRequest(http.MethodGet, "/v1/alerts", nil)
	req.Header.Set("Authorization", "Bearer "+ownerTok)
	rr := httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusOK {
		t.Fatalf("list status %d body %s", rr.Code, rr.Body.String())
	}
	if !strings.Contains(rr.Body.String(), "alert-a") || strings.Contains(rr.Body.String(), "alert-b") {
		t.Fatalf("list leaked or missed: %s", rr.Body.String())
	}
	if len(st.alertCalls) != 1 || st.alertCalls[0] != "user-a" {
		t.Fatalf("list owner calls = %v", st.alertCalls)
	}

	// The other owner cannot acknowledge it.
	req = httptest.NewRequest(http.MethodPost, "/v1/alerts/alert-a/ack", nil)
	req.Header.Set("Authorization", "Bearer "+otherTok)
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusNotFound {
		t.Fatalf("other ack status %d body %s", rr.Code, rr.Body.String())
	}
	if st.alerts[0].Acknowledged {
		t.Fatal("other owner acknowledged the alert")
	}
	if st.ackCalls[len(st.ackCalls)-1] != "user-b" {
		t.Fatalf("ack owner = %v", st.ackCalls)
	}

	req = httptest.NewRequest(http.MethodPost, "/v1/alerts/alert-a/ack", nil)
	req.Header.Set("Authorization", "Bearer "+ownerTok)
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusOK || !strings.Contains(rr.Body.String(), `"acknowledged":true`) {
		t.Fatalf("ack status %d body %s", rr.Code, rr.Body.String())
	}
	if !st.alerts[0].Acknowledged {
		t.Fatal("owner ack did not stick")
	}

	// Geofences are scoped to the account, and the body cannot choose an owner.
	req = httptest.NewRequest(http.MethodGet, "/v1/geofences", nil)
	req.Header.Set("Authorization", "Bearer "+ownerTok)
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusOK || strings.Contains(rr.Body.String(), "Secret") || !strings.Contains(rr.Body.String(), "Yard") {
		t.Fatalf("geofence list %d %s", rr.Code, rr.Body.String())
	}

	req = httptest.NewRequest(http.MethodPost, "/v1/geofences", strings.NewReader(
		`{"name":" Gate ","lat":28.7,"lng":77.1,"radiusM":150,"ownerId":"user-b"}`,
	))
	req.Header.Set("Authorization", "Bearer "+ownerTok)
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusCreated || !strings.Contains(rr.Body.String(), "fence-new") {
		t.Fatalf("create %d %s", rr.Code, rr.Body.String())
	}
	if len(st.createdFor) != 1 || st.createdFor[0] != "user-a" || st.created[0].Name != "Gate" || st.created[0].RadiusM != 150 {
		t.Fatalf("created = %+v for %v", st.created, st.createdFor)
	}

	req = httptest.NewRequest(http.MethodDelete, "/v1/geofences/fence-b", nil)
	req.Header.Set("Authorization", "Bearer "+ownerTok)
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusNotFound {
		t.Fatalf("delete other %d", rr.Code)
	}

	req = httptest.NewRequest(http.MethodPost, "/v1/geofences", strings.NewReader(`{"name":"Bad","lat":28.6,"lng":77.2,"radiusM":0}`))
	req.Header.Set("Authorization", "Bearer "+ownerTok)
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusBadRequest || !strings.Contains(rr.Body.String(), "radius must be positive") {
		t.Fatalf("bad radius %d %s", rr.Code, rr.Body.String())
	}

	req = httptest.NewRequest(http.MethodGet, "/v1/alerts", nil)
	req.Header.Set("Origin", "https://evil.example")
	req.Header.Set("Authorization", "Bearer "+ownerTok)
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusForbidden {
		t.Fatalf("origin %d", rr.Code)
	}

	req = httptest.NewRequest(http.MethodGet, "/v1/alerts", nil)
	rr = httptest.NewRecorder()
	h.ServeHTTP(rr, req)
	if rr.Code != http.StatusUnauthorized {
		t.Fatalf("no token %d", rr.Code)
	}
}

func mustToken(t *testing.T, secret, userID string) string {
	t.Helper()
	tok, err := auth.Issue(secret, auth.Claims{
		UserID:    userID,
		Phone:     "+910000000000",
		ExpiresAt: time.Now().Add(time.Hour).Unix(),
	})
	if err != nil {
		t.Fatal(err)
	}
	return tok
}
