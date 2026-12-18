/**
 * Typed REST client for the Truck Tracker backend.
 */
import { useAuthStore } from '../store/auth';
import { env } from './env';
import type { ExchangeResponse, TruckSummary, Position, Trip, Stop, FleetAlert, Geofence } from './types';

function baseUrl() {
  const override = (globalThis as { __TRUCK_API_BASE__?: string }).__TRUCK_API_BASE__;
  return (override || env.API_BASE).replace(/\/$/, '');
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = useAuthStore.getState().apiToken;
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const res = await fetch(`${baseUrl()}${path}`, { ...init, headers });
  if (!res.ok) {
    // 401 → token expired or invalid; clear session so navigator flips to Login.
    if (res.status === 401) {
      useAuthStore.getState().clear();
    }
    const body = await res.text().catch(() => '');
    // Backend errors are JSON like {"error":"..."}; surface just the message.
    let message = body || res.statusText;
    try {
      const parsed = JSON.parse(body);
      if (parsed && typeof parsed.error === 'string') message = parsed.error;
    } catch {
      // not JSON — keep raw text
    }
    throw new ApiError(message, res.status);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

// --- endpoints ---

export function exchangeFirebaseToken(firebaseIdToken: string) {
  return request<ExchangeResponse>('/v1/auth/exchange', {
    method: 'POST',
    body: JSON.stringify({ firebaseIdToken }),
  });
}

export function listTrucks() {
  return request<TruckSummary[]>('/v1/trucks');
}

export function getTruck(id: string) {
  return request<TruckSummary>(`/v1/trucks/${encodeURIComponent(id)}`);
}

export function getHistory(id: string, fromISO: string, toISO: string, limit = 500) {
  const params = new URLSearchParams({ from: fromISO, to: toISO, limit: String(limit) });
  return request<Position[]>(`/v1/trucks/${encodeURIComponent(id)}/history?${params}`);
}

function windowQuery(fromISO: string, toISO: string, limit: number) {
  return new URLSearchParams({ from: fromISO, to: toISO, limit: String(limit) });
}

export function getTrips(id: string, fromISO: string, toISO: string, limit = 20) {
  const params = windowQuery(fromISO, toISO, limit);
  return request<Trip[]>(`/v1/trucks/${encodeURIComponent(id)}/trips?${params}`);
}

export function getStops(id: string, fromISO: string, toISO: string, limit = 20) {
  const params = windowQuery(fromISO, toISO, limit);
  return request<Stop[]>(`/v1/trucks/${encodeURIComponent(id)}/stops?${params}`);
}

export function listAlerts(limit = 50) {
  return request<FleetAlert[]>(`/v1/alerts?limit=${limit}`);
}

export function acknowledgeAlert(id: string) {
  return request<FleetAlert>(`/v1/alerts/${encodeURIComponent(id)}/ack`, { method: 'POST' });
}

export interface GeofenceInput {
  name: string;
  lat: number;
  lng: number;
  radiusM: number;
}

export function listGeofences() {
  return request<Geofence[]>('/v1/geofences');
}

export function createGeofence(body: GeofenceInput) {
  return request<Geofence>('/v1/geofences', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function deleteGeofence(id: string) {
  return request<void>(`/v1/geofences/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// --- WS URL helper ---

export function liveWebSocketURL() {
  const token = useAuthStore.getState().apiToken ?? '';
  const httpUrl = new URL(`${baseUrl()}/v1/live`);
  // URL.protocol is read-only in the TypeScript DOM lib. Rewriting the
  // scheme keeps http→ws and https→wss without assigning the property.
  const wsUrl = new URL(httpUrl.href.replace(/^http/, 'ws'));
  wsUrl.searchParams.set('token', token);
  return wsUrl.toString();
}
