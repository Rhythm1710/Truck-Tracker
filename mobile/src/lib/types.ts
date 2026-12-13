/**
 * Shared API types — keep in sync with backend internal/models/models.go.
 *
 * If you change the backend wire format, change here too. We don't auto-generate
 * because the surface is small; revisit if it grows.
 */
import type { Status } from '../theme';

export interface Position {
  deviceId: string;
  imei: string;
  lat: number;
  lng: number;
  speed: number;        // km/h
  heading: number;      // degrees
  ignition: boolean;
  /** False or absent when the tracker did not send an ACC/ignition bit. */
  ignitionKnown?: boolean;
  deviceAt: string;     // RFC 3339 timestamp from the tracker
  at: string;           // RFC 3339 timestamp from the server
}

export interface Device {
  id: string;
  imei: string;
  plate: string;
  label?: string;
  ownerId: string;
}

export interface TruckSummary {
  device: Device;
  latest?: Position;
}

export interface ExchangeResponse {
  apiToken: string;
  expiresAt: string;
}

/** A dwell. `open` is true until a later fix leaves the radius. */
export interface Stop {
  id: string;
  deviceId: string;
  start: string;
  end: string;
  lat: number;
  lng: number;
  durationSec: number;
  open: boolean;
}

/** Movement between stops. Speeds are km/h, distance is meters. */
export interface Trip {
  id: string;
  deviceId: string;
  start: string;
  end: string;
  startLat: number;
  startLng: number;
  endLat: number;
  endLng: number;
  distanceM: number;
  durationSec: number;
  maxSpeed: number;
  avgSpeed: number;
  open: boolean;
}

/** One geofence, idle, or over-speed episode. */
export interface FleetAlert {
  id: string;
  deviceId: string;
  plate?: string;
  type: 'geofence_enter' | 'geofence_exit' | 'idle' | 'overspeed' | string;
  at: string;
  details: AlertDetails;
  acknowledged: boolean;
}

export interface AlertDetails {
  geofenceId?: string;
  geofenceName?: string;
  lat?: number;
  lng?: number;
  radiusM?: number;
  speed?: number;
  limitKmh?: number;
  durationSec?: number;
  /** True when idle used speed ≈ 0 because the ping had no ignition flag. */
  speedFallback?: boolean;
}

export type WSMessage =
  | { type: 'position'; data: Position };

/**
 * Derive a human-readable status string from a Position. Mirrors the
 * server-side `(*Position).Status()` in Go.
 */
export function statusFromPosition(p: Position | undefined): Status {
  if (!p) return 'Offline';
  const ageMins = (Date.now() - new Date(p.at).getTime()) / 60000;
  if (ageMins > 15) return 'Offline';
  if (p.ignition && p.speed > 5) return 'Running';
  if (p.ignition) return 'Idle';
  return 'Stopped';
}

export interface Geofence {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radiusM: number;
  createdAt?: string;
}

export function formatRelativeTime(iso: string | undefined, now = Date.now()): string {
  if (!iso) return '—';
  const ageSecs = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (ageSecs < 60) return 'Just now';
  const ageMins = Math.floor(ageSecs / 60);
  if (ageMins < 60) return `${ageMins} min ago`;
  const ageHours = Math.floor(ageMins / 60);
  if (ageHours < 24) return `${ageHours} hr ago`;
  return `${Math.floor(ageHours / 24)} day ago`;
}
