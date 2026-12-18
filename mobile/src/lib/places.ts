/**
 * Reverse geocoding. The API returns lat/lng only.
 * OpenStreetMap Nominatim, one request at a time, results cached in memory.
 */

export interface GeoAddress {
  road?: string;
  highway?: string;
  suburb?: string;
  neighbourhood?: string;
  quarter?: string;
  village?: string;
  town?: string;
  city?: string;
  hamlet?: string;
}

export interface PlaceName {
  line: string;
  short: string;
}

export function coordLabel(lat: number, lng: number): string {
  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

/** "NH 44, Zirakpur" when both exist, otherwise the locality, otherwise the fallback. */
export function formatPlace(addr: GeoAddress | undefined, fallback: string): PlaceName {
  const road = addr?.road || addr?.highway || '';
  const area = addr?.suburb || addr?.neighbourhood || addr?.quarter
    || addr?.village || addr?.town || addr?.city || addr?.hamlet || '';
  const short = area || road || fallback;
  const line = road && area ? `${road}, ${area}` : short;
  return { line, short };
}

const cache = new Map<string, PlaceName>();
const inflight = new Map<string, Promise<PlaceName>>();
let chain: Promise<void> = Promise.resolve();

function delay(ms: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function fetchPlace(lat: number, lng: number): Promise<PlaceName> {
  const fallback = coordLabel(lat, lng);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lng))}&zoom=16`;
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'TruckTracker/0.1 (fleet mobile)',
      },
    });
    if (!res.ok) return { line: fallback, short: fallback };
    const body = (await res.json()) as { address?: GeoAddress };
    return formatPlace(body.address, fallback);
  } catch {
    return { line: fallback, short: fallback };
  } finally {
    clearTimeout(timer);
  }
}

export function reverseGeocode(lat: number, lng: number): Promise<PlaceName> {
  const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  const pending = inflight.get(key);
  if (pending) return pending;

  const job = chain.then(async () => {
    const value = await fetchPlace(lat, lng);
    cache.set(key, value);
    return value;
  });
  inflight.set(key, job);
  chain = job.then(() => delay(1100), () => delay(1100));
  job.finally(() => {
    inflight.delete(key);
  }).catch(() => {});
  return job;
}
