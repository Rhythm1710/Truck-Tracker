// Package models holds shared domain structs used across packages.
//
// These are the "wire" shapes — they're what flows through the Position Bus,
// what handlers serialize to JSON, and what sqlc-generated types are mapped to.
package models

import (
	"encoding/json"
	"time"
)

// Position is a single GPS fix from a tracker, after protocol decoding.
type Position struct {
	DeviceID string  `json:"deviceId"`
	IMEI     string  `json:"imei"`
	Lat      float64 `json:"lat"`
	Lng      float64 `json:"lng"`
	SpeedKmh float64 `json:"speed"`
	Heading  float64 `json:"heading"`  // degrees, 0 = north
	Ignition bool    `json:"ignition"` // true = engine on
	// IgnitionKnown is false when this ping has no usable ACC bit. GT06
	// location frames leave it false unless course-status bit 6 is set;
	// PT06's ACC byte and alarm frames set it. Idle detection then uses
	// reported speed near 0. The flag rides the live ping and is not stored.
	IgnitionKnown bool      `json:"ignitionKnown,omitempty"`
	DeviceAt      time.Time `json:"deviceAt"` // timestamp from the tracker itself
	RecvAt        time.Time `json:"at"`       // timestamp when our server received it
}

// Device is a registered tracker tied to a user.
type Device struct {
	ID      string `json:"id"`
	IMEI    string `json:"imei"`
	Plate   string `json:"plate"`
	Label   string `json:"label,omitempty"`
	OwnerID string `json:"ownerId"`
}

// User is the human who logs in via OTP.
type User struct {
	ID    string `json:"id"`
	Phone string `json:"phone"`
	Name  string `json:"name,omitempty"`
}

// TruckSummary is what GET /v1/trucks returns — device + its latest position.
type TruckSummary struct {
	Device Device    `json:"device"`
	Latest *Position `json:"latest,omitempty"` // nil if device never reported
}

// Stop is a dwell: the truck stayed inside a small radius for at least the
// configured minimum duration. End is the latest fix while the dwell holds.
// Open is true until a later fix falls outside that radius.
type Stop struct {
	ID          string    `json:"id"`
	DeviceID    string    `json:"deviceId"`
	Start       time.Time `json:"start"`
	End         time.Time `json:"end"`
	Lat         float64   `json:"lat"`
	Lng         float64   `json:"lng"`
	DurationSec int64     `json:"durationSec"`
	Open        bool      `json:"open"`
}

// Trip is movement between dwells. End is the arrival fix when a stop closes
// the trip, or the latest fix when the truck is still moving (Open).
// Speeds are km/h. Distance is meters along the fixes, not a straight line.
type Trip struct {
	ID          string    `json:"id"`
	DeviceID    string    `json:"deviceId"`
	Start       time.Time `json:"start"`
	End         time.Time `json:"end"`
	StartLat    float64   `json:"startLat"`
	StartLng    float64   `json:"startLng"`
	EndLat      float64   `json:"endLat"`
	EndLng      float64   `json:"endLng"`
	DistanceM   float64   `json:"distanceM"`
	DurationSec int64     `json:"durationSec"`
	MaxSpeedKmh float64   `json:"maxSpeed"`
	AvgSpeedKmh float64   `json:"avgSpeed"`
	Open        bool      `json:"open"`
}

const (
	AlertGeofenceEnter = "geofence_enter"
	AlertGeofenceExit  = "geofence_exit"
	AlertIdle          = "idle"
	AlertOverspeed     = "overspeed"
)

// Geofence is a circle an owner draws around a place. It applies to every
// truck on that owner's account.
type Geofence struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Lat       float64   `json:"lat"`
	Lng       float64   `json:"lng"`
	RadiusM   float64   `json:"radiusM"`
	CreatedAt time.Time `json:"createdAt,omitempty"`
}

// AlertDetails is the small JSON blob stored with an alert.
type AlertDetails struct {
	GeofenceID    string  `json:"geofenceId,omitempty"`
	GeofenceName  string  `json:"geofenceName,omitempty"`
	Lat           float64 `json:"lat,omitempty"`
	Lng           float64 `json:"lng,omitempty"`
	RadiusM       float64 `json:"radiusM,omitempty"`
	SpeedKmh      float64 `json:"speed,omitempty"`
	LimitKmh      float64 `json:"limitKmh,omitempty"`
	DurationSec   int64   `json:"durationSec,omitempty"`
	SpeedFallback bool    `json:"speedFallback,omitempty"`
}

// Alert is one geofence, idle, or over-speed event. A continuous episode
// is one row; later pings in the same episode do not insert another.
type Alert struct {
	ID           string          `json:"id,omitempty"`
	DeviceID     string          `json:"deviceId"`
	Plate        string          `json:"plate,omitempty"`
	Type         string          `json:"type"`
	At           time.Time       `json:"at"`
	Details      json.RawMessage `json:"details"`
	Acknowledged bool            `json:"acknowledged"`
	DedupeKey    string          `json:"-"`
}

// Status derives a human label from a Position. Stays in models so mobile
// can reuse the same thresholds via API responses.
func (p *Position) Status() string {
	if p == nil {
		return "Offline"
	}
	if time.Since(p.RecvAt) > 15*time.Minute {
		return "Offline"
	}
	switch {
	case p.Ignition && p.SpeedKmh > 5:
		return "Running"
	case p.Ignition:
		return "Idle"
	default:
		return "Stopped"
	}
}
