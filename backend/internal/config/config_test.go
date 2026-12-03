package config

import (
	"slices"
	"strings"
	"testing"
	"time"
)

func TestValidate_RejectsShortSecret(t *testing.T) {
	c := Config{
		AppJWTSecret: "too-short",
		AppJWTTTL:    time.Hour,
	}
	err := c.Validate()
	if err == nil {
		t.Fatal("expected error for short secret")
	}
	if !strings.Contains(err.Error(), "APP_JWT_SECRET") {
		t.Errorf("error should mention APP_JWT_SECRET, got %v", err)
	}
}

func TestValidate_RejectsShortTTL(t *testing.T) {
	c := Config{
		AppJWTSecret: strings.Repeat("x", 32),
		AppJWTTTL:    10 * time.Second,
	}
	if err := c.Validate(); err == nil {
		t.Fatal("expected error for short TTL")
	}
}

func TestValidate_RejectsNegativeStopRadius(t *testing.T) {
	c := Config{
		AppJWTSecret:     strings.Repeat("x", 32),
		AppJWTTTL:        time.Hour,
		StopRadiusMeters: -1,
	}
	if err := c.Validate(); err == nil {
		t.Fatal("expected error for negative stop radius")
	}
}

func TestValidate_AcceptsGood(t *testing.T) {
	c := Config{
		AppJWTSecret: strings.Repeat("x", 32),
		AppJWTTTL:    24 * time.Hour,
	}
	if err := c.Validate(); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
}

func testConfigEnv(t *testing.T) {
	t.Helper()
	t.Setenv("DATABASE_URL", "postgres://localhost/trucktracker")
	t.Setenv("FIREBASE_CREDENTIALS_PATH", "firebase.json")
	t.Setenv("APP_JWT_SECRET", strings.Repeat("x", 32))
}

func TestLoad_DefaultAllowedOrigins(t *testing.T) {
	testConfigEnv(t)
	t.Setenv("ALLOWED_ORIGINS", "")

	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	want := []string{
		"https://trucktracker.rhythmarora.dev",
		"http://localhost:8081",
		"http://localhost:19006",
	}
	if !slices.Equal(cfg.AllowedOrigins, want) {
		t.Fatalf("AllowedOrigins = %#v, want %#v", cfg.AllowedOrigins, want)
	}
}

func TestLoad_ParsesAllowedOrigins(t *testing.T) {
	testConfigEnv(t)
	t.Setenv("ALLOWED_ORIGINS", " https://app.example , http://localhost:3000, ")

	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"https://app.example", "http://localhost:3000"}
	if !slices.Equal(cfg.AllowedOrigins, want) {
		t.Fatalf("AllowedOrigins = %#v, want %#v", cfg.AllowedOrigins, want)
	}
}

func TestLoad_StopDetectionDefaults(t *testing.T) {
	testConfigEnv(t)
	t.Setenv("ALLOWED_ORIGINS", "")

	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.StopRadiusMeters != 50 {
		t.Fatalf("StopRadiusMeters = %v, want 50", cfg.StopRadiusMeters)
	}
	if cfg.StopMinDuration != 5*time.Minute {
		t.Fatalf("StopMinDuration = %s, want 5m", cfg.StopMinDuration)
	}

	t.Setenv("STOP_RADIUS_METERS", "75")
	t.Setenv("STOP_MIN_DURATION", "2m")
	cfg, err = Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.StopRadiusMeters != 75 || cfg.StopMinDuration != 2*time.Minute {
		t.Fatalf("override = %v %s", cfg.StopRadiusMeters, cfg.StopMinDuration)
	}
}

func TestOriginAllowed(t *testing.T) {
	allowed := []string{
		"https://trucktracker.rhythmarora.dev",
		"http://localhost:8081",
		"http://localhost:19006",
	}
	tests := []struct {
		name   string
		origin string
		want   bool
	}{
		{name: "allowed", origin: "https://trucktracker.rhythmarora.dev", want: true},
		{name: "allowed local", origin: "http://localhost:8081", want: true},
		{name: "disallowed", origin: "https://evil.example", want: false},
		{name: "disallowed prefix", origin: "https://trucktracker.rhythmarora.dev.evil.example", want: false},
		{name: "empty", origin: "", want: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := OriginAllowed(tt.origin, allowed); got != tt.want {
				t.Fatalf("OriginAllowed(%q) = %v, want %v", tt.origin, got, tt.want)
			}
		})
	}
}
