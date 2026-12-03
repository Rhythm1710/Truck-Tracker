-- Stops and trips derived from positions.
-- A row is open while the truck is still in that dwell or still on that drive.
-- (device_id, started_at) is the identity the detector upserts, so a restart
-- that rebuilds the same segment updates the row instead of inserting another.

CREATE TABLE stops (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_id   UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    started_at  TIMESTAMPTZ NOT NULL,
    ended_at    TIMESTAMPTZ NOT NULL,
    lat         DOUBLE PRECISION NOT NULL,
    lng         DOUBLE PRECISION NOT NULL,
    open        BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (device_id, started_at)
);
CREATE INDEX idx_stops_device_started ON stops (device_id, started_at DESC);
CREATE INDEX idx_stops_open ON stops (device_id) WHERE open;

CREATE TABLE trips (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_id     UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    started_at    TIMESTAMPTZ NOT NULL,
    ended_at      TIMESTAMPTZ NOT NULL,
    start_lat     DOUBLE PRECISION NOT NULL,
    start_lng     DOUBLE PRECISION NOT NULL,
    end_lat       DOUBLE PRECISION NOT NULL,
    end_lng       DOUBLE PRECISION NOT NULL,
    distance_m    DOUBLE PRECISION NOT NULL DEFAULT 0,
    max_speed_kmh REAL NOT NULL DEFAULT 0,
    avg_speed_kmh REAL NOT NULL DEFAULT 0,
    open          BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (device_id, started_at)
);
CREATE INDEX idx_trips_device_started ON trips (device_id, started_at DESC);
CREATE INDEX idx_trips_open ON trips (device_id) WHERE open;
