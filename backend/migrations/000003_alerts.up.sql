-- Geofences belong to an account and apply to every truck that account owns.
-- Alerts are one row per continuous episode. dedupe_key is the episode id the
-- detector upserts, so a restart that sees the same crossing does not insert
-- another alert. alert_runtime and geofence_presence are the cursor that
-- keeps an open idle, over-speed run, or inside/outside state across restarts.

CREATE TABLE geofences (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    lat         DOUBLE PRECISION NOT NULL,
    lng         DOUBLE PRECISION NOT NULL,
    radius_m    DOUBLE PRECISION NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT geofences_radius_positive CHECK (radius_m > 0),
    CONSTRAINT geofences_lat_range CHECK (lat >= -90 AND lat <= 90),
    CONSTRAINT geofences_lng_range CHECK (lng >= -180 AND lng <= 180)
);
CREATE INDEX idx_geofences_owner ON geofences (owner_id);

CREATE TABLE alerts (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_id        UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    type             TEXT NOT NULL,
    started_at       TIMESTAMPTZ NOT NULL,
    details          JSONB NOT NULL DEFAULT '{}'::jsonb,
    acknowledged     BOOLEAN NOT NULL DEFAULT FALSE,
    acknowledged_at  TIMESTAMPTZ,
    dedupe_key       TEXT NOT NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT alerts_type_known CHECK (type IN ('geofence_enter', 'geofence_exit', 'idle', 'overspeed')),
    UNIQUE (device_id, dedupe_key)
);
CREATE INDEX idx_alerts_device_started ON alerts (device_id, started_at DESC);

CREATE TABLE geofence_presence (
    device_id    UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    geofence_id  UUID NOT NULL REFERENCES geofences(id) ON DELETE CASCADE,
    inside       BOOLEAN NOT NULL,
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (device_id, geofence_id)
);

CREATE TABLE alert_runtime (
    device_id     UUID PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
    idle_since    TIMESTAMPTZ,
    idle_lat      DOUBLE PRECISION,
    idle_lng      DOUBLE PRECISION,
    idle_mode     TEXT NOT NULL DEFAULT '',
    idle_alerted  BOOLEAN NOT NULL DEFAULT FALSE,
    over_since    TIMESTAMPTZ,
    over_count    INTEGER NOT NULL DEFAULT 0,
    over_alerted  BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
