// Package config loads environment-based configuration once at startup.
package config

import (
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/kelseyhightower/envconfig"
)

const minJWTSecretLen = 32 // bytes of entropy (HMAC-SHA256 floor)

type Config struct {
	HTTPAddr string `envconfig:"HTTP_ADDR" default:":8080"`
	TCPAddr  string `envconfig:"TCP_ADDR"  default:":5023"`

	DatabaseURL string `envconfig:"DATABASE_URL" required:"true"`

	FirebaseCredentialsPath string `envconfig:"FIREBASE_CREDENTIALS_PATH" required:"true"`

	AppJWTSecret string        `envconfig:"APP_JWT_SECRET" required:"true"`
	AppJWTTTL    time.Duration `envconfig:"APP_JWT_TTL"    default:"24h"`

	LogLevel string `envconfig:"LOG_LEVEL" default:"info"`

	// AllowedOrigins is the browser Origin allowlist for CORS and the live
	// WebSocket. Comma-separated. Unset or blank uses the production site
	// plus local Metro and Expo web origins. Requests with no Origin header
	// are always allowed.
	AllowedOrigins []string `envconfig:"ALLOWED_ORIGINS"`

	// AllowedPhones restricts who may sign in: E.164 numbers, comma-separated
	// (e.g. +919876543210). Unset or blank allows any verified Firebase phone.
	AllowedPhones []string `envconfig:"ALLOWED_PHONES"`

	// Optional: when true, mount /metrics. Default off in case the deploy is
	// behind a shared LB and the operator wants to keep metrics private.
	MetricsEnabled bool `envconfig:"METRICS_ENABLED" default:"true"`

	// Stop detection. A truck is stopped when its fixes stay within
	// StopRadiusMeters of the dwell centroid for at least StopMinDuration.
	// Zero uses 50 m and 5 minutes.
	StopRadiusMeters float64       `envconfig:"STOP_RADIUS_METERS" default:"50"`
	StopMinDuration  time.Duration `envconfig:"STOP_MIN_DURATION" default:"5m"`

	// Idle alert. The truck must stay within IdleRadiusMeters while the
	// engine is on (or, when the ping has no ignition flag, while reported
	// speed stays at or below IdleMaxSpeedKmh) for at least IdleMinDuration.
	// Zero uses 50 m, 10 minutes, and 1 km/h.
	IdleRadiusMeters float64       `envconfig:"IDLE_RADIUS_METERS" default:"50"`
	IdleMinDuration  time.Duration `envconfig:"IDLE_MIN_DURATION" default:"10m"`
	IdleMaxSpeedKmh  float64       `envconfig:"IDLE_MAX_SPEED_KMH" default:"1"`

	// Over-speed alert. Reported speed (or speed computed from two pings
	// when the tracker reports about 0) must exceed this for two consecutive
	// samples. Zero uses 80 km/h.
	OverspeedKmh float64 `envconfig:"OVERSPEED_KMH" default:"80"`
}

// SlogLevel converts the LogLevel string to a slog.Level, defaulting to Info.
func (c Config) SlogLevel() slog.Level {
	var l slog.Level
	if err := l.UnmarshalText([]byte(strings.ToUpper(c.LogLevel))); err != nil {
		return slog.LevelInfo
	}
	return l
}

// Validate enforces invariants that envconfig can't express via struct tags.
func (c Config) Validate() error {
	if len(c.AppJWTSecret) < minJWTSecretLen {
		return fmt.Errorf(
			"APP_JWT_SECRET must be at least %d characters (got %d). "+
				"Generate one with: openssl rand -base64 32",
			minJWTSecretLen, len(c.AppJWTSecret),
		)
	}
	if c.AppJWTTTL < time.Minute {
		return errors.New("APP_JWT_TTL must be ≥ 1m")
	}
	if c.StopRadiusMeters < 0 {
		return errors.New("STOP_RADIUS_METERS must be ≥ 0")
	}
	if c.StopMinDuration < 0 {
		return errors.New("STOP_MIN_DURATION must be ≥ 0")
	}
	if c.IdleRadiusMeters < 0 {
		return errors.New("IDLE_RADIUS_METERS must be ≥ 0")
	}
	if c.IdleMinDuration < 0 {
		return errors.New("IDLE_MIN_DURATION must be ≥ 0")
	}
	if c.IdleMaxSpeedKmh < 0 {
		return errors.New("IDLE_MAX_SPEED_KMH must be ≥ 0")
	}
	if c.OverspeedKmh < 0 {
		return errors.New("OVERSPEED_KMH must be ≥ 0")
	}
	return nil
}

// Load reads environment variables, validates, and returns a populated Config.
func Load() (Config, error) {
	var c Config
	if err := envconfig.Process("", &c); err != nil {
		return Config{}, err
	}
	c.AllowedOrigins = normalizeOrigins(c.AllowedOrigins)
	c.AllowedPhones = normalizePhones(c.AllowedPhones)
	if len(c.AllowedOrigins) == 0 {
		c.AllowedOrigins = defaultAllowedOrigins()
	}
	if err := c.Validate(); err != nil {
		return Config{}, err
	}
	return c, nil
}

// normalizePhones strips spaces and dashes and drops blanks so
// "+91 98765-43210" and "+919876543210" match the same Firebase phone.
func normalizePhones(in []string) []string {
	out := make([]string, 0, len(in))
	for _, p := range in {
		p = strings.NewReplacer(" ", "", "-", "").Replace(strings.TrimSpace(p))
		if p != "" {
			out = append(out, p)
		}
	}
	return out
}

// defaultAllowedOrigins is the allowlist when ALLOWED_ORIGINS is unset.
func defaultAllowedOrigins() []string {
	return []string{
		"https://trucktracker.rhythmarora.dev",
		"http://localhost:8081",
		"http://localhost:19006",
		// The iOS app reaches the API through an SSH tunnel on the Mac, and
		// React Native's WebSocket sends the ws URL's own origin.
		"http://localhost:8080",
		"http://127.0.0.1:8080",
	}
}

// normalizeOrigins trims entries and drops blanks left by a trailing comma.
func normalizeOrigins(in []string) []string {
	if len(in) == 0 {
		return nil
	}
	out := make([]string, 0, len(in))
	for _, o := range in {
		o = strings.TrimSpace(o)
		if o == "" {
			continue
		}
		out = append(out, o)
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

// OriginAllowed reports whether origin may call the API or upgrade /v1/live.
// A blank origin is allowed (native app, curl, health checks). Any other
// value must match an allowlist entry exactly, ignoring case.
func OriginAllowed(origin string, allowed []string) bool {
	origin = strings.TrimSpace(origin)
	if origin == "" {
		return true
	}
	for _, a := range allowed {
		if strings.EqualFold(origin, strings.TrimSpace(a)) {
			return true
		}
	}
	return false
}
