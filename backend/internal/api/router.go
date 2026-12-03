// Package api wires the chi router with all REST handlers.
package api

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
	chim "github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"

	"github.com/rhythm/truck-tracker/internal/api/middleware"
	"github.com/rhythm/truck-tracker/internal/auth"
	"github.com/rhythm/truck-tracker/internal/config"
	"github.com/rhythm/truck-tracker/internal/models"
	"github.com/rhythm/truck-tracker/internal/store"
)

const maxAuthBody = 8 * 1024 // 8 KiB cap on /auth/exchange POST body.

// storeReader is the data the HTTP handlers use. *store.Store implements it.
type storeReader interface {
	EnsureUserByPhone(ctx context.Context, phone string) (string, error)
	ListTrucks(ctx context.Context, ownerID string) ([]models.TruckSummary, error)
	GetTruck(ctx context.Context, ownerID, deviceID string) (models.TruckSummary, error)
	ListPositionHistory(ctx context.Context, ownerID, deviceID string, from, to time.Time, limit int) ([]models.Position, error)
	ListTrips(ctx context.Context, ownerID, deviceID string, from, to time.Time, limit int) ([]models.Trip, error)
	ListStops(ctx context.Context, ownerID, deviceID string, from, to time.Time, limit int) ([]models.Stop, error)
}

var _ storeReader = (*store.Store)(nil)

type Deps struct {
	Store        storeReader
	Firebase     *auth.Firebase
	AppJWTSecret string
	AppJWTTTL    time.Duration
	WSHandler    http.Handler // ws.Hub
	Log          *slog.Logger

	// Optional Prometheus collector handler. If non-nil, mounted on /metrics.
	MetricsHandler http.Handler

	// AllowedOrigins is the browser Origin allowlist. Empty rejects every
	// non-empty Origin. Requests with no Origin header are allowed.
	AllowedOrigins []string
}

func NewRouter(d Deps) http.Handler {
	r := chi.NewRouter()

	r.Use(chim.RequestID)
	r.Use(chim.RealIP)
	r.Use(middleware.RequestLogger(d.Log))
	r.Use(chim.Recoverer)
	r.Use(requireAllowedOrigin(d.AllowedOrigins))
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   d.AllowedOrigins,
		AllowedMethods:   []string{"GET", "POST", "OPTIONS"},
		AllowedHeaders:   []string{"Authorization", "Content-Type"},
		AllowCredentials: false,
		MaxAge:           300,
	}))

	r.Get("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})

	if d.MetricsHandler != nil {
		r.Handle("/metrics", d.MetricsHandler)
	}

	// Per-IP rate limiter for the auth/exchange endpoint: 10 req/min/IP,
	// burst of 3. Cheap and effective against credential-stuffing bots.
	authLimiter := middleware.NewRateLimiter(10.0/60.0, 3, 5*time.Minute)

	r.Route("/v1", func(r chi.Router) {
		// websocket — long-lived, exempt from the 30s REST timeout
		r.Handle("/live", d.WSHandler)

		// REST routes with a request timeout
		r.Group(func(r chi.Router) {
			r.Use(chim.Timeout(30 * time.Second))

			// public, rate-limited
			r.With(authLimiter.Middleware).Post("/auth/exchange", d.exchangeHandler())

			// authenticated
			r.Group(func(r chi.Router) {
				r.Use(middleware.RequireAuth(d.AppJWTSecret))
				r.Get("/trucks", d.listTrucksHandler())
				r.Get("/trucks/{id}", d.getTruckHandler())
				r.Get("/trucks/{id}/history", d.historyHandler())
				r.Get("/trucks/{id}/trips", d.tripsHandler())
				r.Get("/trucks/{id}/stops", d.stopsHandler())
			})
		})
	})

	return r
}

// requireAllowedOrigin rejects a non-empty Origin that is not on the list.
// A missing Origin (native app, curl, health checks) is allowed.
func requireAllowedOrigin(allowed []string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if config.OriginAllowed(r.Header.Get("Origin"), allowed) {
				next.ServeHTTP(w, r)
				return
			}
			writeErr(w, http.StatusForbidden, "origin not allowed")
		})
	}
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

type exchangeReq struct {
	FirebaseIDToken string `json:"firebaseIdToken"`
}
type exchangeResp struct {
	APIToken  string    `json:"apiToken"`
	ExpiresAt time.Time `json:"expiresAt"`
}

func (d Deps) exchangeHandler() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		log := middleware.LogFrom(r.Context())

		// Cap request body — defends against a 10GB POST eating memory.
		body := http.MaxBytesReader(w, r.Body, maxAuthBody)
		defer body.Close()

		var req exchangeReq
		if err := json.NewDecoder(body).Decode(&req); err != nil || req.FirebaseIDToken == "" {
			if errors.Is(err, io.EOF) || req.FirebaseIDToken == "" {
				writeErr(w, http.StatusBadRequest, "missing firebaseIdToken")
				return
			}
			writeErr(w, http.StatusBadRequest, "bad request")
			return
		}

		phone, err := d.Firebase.VerifyIDToken(r.Context(), req.FirebaseIDToken)
		if err != nil {
			log.Warn("auth: firebase verify failed", "err", err)
			writeErr(w, http.StatusUnauthorized, "invalid firebase token")
			return
		}

		uid, err := d.Store.EnsureUserByPhone(r.Context(), phone)
		if err != nil {
			log.Error("auth: ensure user", "err", err)
			writeErr(w, http.StatusInternalServerError, "internal")
			return
		}

		exp := time.Now().Add(d.AppJWTTTL)
		tok, err := auth.Issue(d.AppJWTSecret, auth.Claims{
			UserID:    uid,
			Phone:     phone,
			ExpiresAt: exp.Unix(),
		})
		if err != nil {
			writeErr(w, http.StatusInternalServerError, "issue token")
			return
		}
		log.Info("auth: issued", "user_id", uid, "phone_masked", maskPhone(phone))
		writeJSON(w, http.StatusOK, exchangeResp{APIToken: tok, ExpiresAt: exp})
	}
}

func (d Deps) listTrucksHandler() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		log := middleware.LogFrom(r.Context())
		claims, _ := middleware.ClaimsFrom(r.Context())
		trucks, err := d.Store.ListTrucks(r.Context(), claims.UserID)
		if err != nil {
			log.Error("api: list trucks", "err", err)
			writeErr(w, http.StatusInternalServerError, "internal")
			return
		}
		writeJSON(w, http.StatusOK, trucks)
	}
}

func (d Deps) getTruckHandler() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		log := middleware.LogFrom(r.Context())
		claims, _ := middleware.ClaimsFrom(r.Context())
		id := chi.URLParam(r, "id")
		if id == "" {
			writeErr(w, http.StatusBadRequest, "missing id")
			return
		}
		truck, err := d.Store.GetTruck(r.Context(), claims.UserID, id)
		if errors.Is(err, store.ErrNotFound) {
			writeErr(w, http.StatusNotFound, "not found")
			return
		}
		if err != nil {
			log.Error("api: get truck", "id", id, "err", err)
			writeErr(w, http.StatusInternalServerError, "internal")
			return
		}
		writeJSON(w, http.StatusOK, truck)
	}
}

// historyHandler returns positions for a given device in a time window.
// Defaults: from = now-24h, to = now, limit = 1000 (capped at 5000 in store).
func (d Deps) historyHandler() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		log := middleware.LogFrom(r.Context())
		claims, _ := middleware.ClaimsFrom(r.Context())
		id := chi.URLParam(r, "id")
		if id == "" {
			writeErr(w, http.StatusBadRequest, "missing id")
			return
		}

		now := time.Now().UTC()
		from := parseTime(r.URL.Query().Get("from"), now.Add(-24*time.Hour))
		to := parseTime(r.URL.Query().Get("to"), now)
		if !from.Before(to) {
			writeErr(w, http.StatusBadRequest, "from must be before to")
			return
		}
		limit := parseInt(r.URL.Query().Get("limit"), 1000)

		positions, err := d.Store.ListPositionHistory(r.Context(), claims.UserID, id, from, to, limit)
		if err != nil {
			log.Error("api: history", "id", id, "err", err)
			writeErr(w, http.StatusInternalServerError, "internal")
			return
		}
		writeJSON(w, http.StatusOK, positions)
	}
}

func (d Deps) tripsHandler() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		owner, id, from, to, limit, ok := d.truckWindow(w, r)
		if !ok {
			return
		}
		trips, err := d.Store.ListTrips(r.Context(), owner, id, from, to, limit)
		if errors.Is(err, store.ErrNotFound) {
			writeErr(w, http.StatusNotFound, "not found")
			return
		}
		if err != nil {
			middleware.LogFrom(r.Context()).Error("api: trips", "id", id, "err", err)
			writeErr(w, http.StatusInternalServerError, "internal")
			return
		}
		writeJSON(w, http.StatusOK, trips)
	}
}

func (d Deps) stopsHandler() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		owner, id, from, to, limit, ok := d.truckWindow(w, r)
		if !ok {
			return
		}
		stops, err := d.Store.ListStops(r.Context(), owner, id, from, to, limit)
		if errors.Is(err, store.ErrNotFound) {
			writeErr(w, http.StatusNotFound, "not found")
			return
		}
		if err != nil {
			middleware.LogFrom(r.Context()).Error("api: stops", "id", id, "err", err)
			writeErr(w, http.StatusInternalServerError, "internal")
			return
		}
		writeJSON(w, http.StatusOK, stops)
	}
}

// truckWindow reads the authenticated user, the truck id, and the from/to/limit
// query. ok is false when the response is already written.
func (d Deps) truckWindow(w http.ResponseWriter, r *http.Request) (owner, id string, from, to time.Time, limit int, ok bool) {
	claims, _ := middleware.ClaimsFrom(r.Context())
	id = chi.URLParam(r, "id")
	if id == "" {
		writeErr(w, http.StatusBadRequest, "missing id")
		return
	}
	now := time.Now().UTC()
	from = parseTime(r.URL.Query().Get("from"), now.Add(-24*time.Hour))
	to = parseTime(r.URL.Query().Get("to"), now)
	if !from.Before(to) {
		writeErr(w, http.StatusBadRequest, "from must be before to")
		return
	}
	limit = parseInt(r.URL.Query().Get("limit"), 100)
	return claims.UserID, id, from, to, limit, true
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

func writeJSON(w http.ResponseWriter, code int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(body)
}

func writeErr(w http.ResponseWriter, code int, msg string) {
	middleware.WriteJSONError(w, code, msg)
}

func parseTime(s string, fallback time.Time) time.Time {
	if s == "" {
		return fallback
	}
	t, err := time.Parse(time.RFC3339, s)
	if err != nil {
		return fallback
	}
	return t
}

func parseInt(s string, fallback int) int {
	if s == "" {
		return fallback
	}
	n, err := strconv.Atoi(s)
	if err != nil || n <= 0 {
		return fallback
	}
	return n
}

// maskPhone reduces +9198765 43210 → +9198***43210 for log lines.
func maskPhone(p string) string {
	if len(p) < 8 {
		return p
	}
	return p[:5] + "***" + p[len(p)-4:]
}
