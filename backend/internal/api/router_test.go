package api

import (
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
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
