/** Local equirectangular helpers. Circles stay round in metres. */

export interface LatLng {
  lat: number;
  lng: number;
}

export interface Padding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface Projector {
  project: (p: LatLng) => { x: number; y: number };
  unproject: (x: number, y: number) => LatLng;
  metersToPx: (meters: number) => number;
}

const M_PER_DEG = 111320;

export function distanceM(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const p1 = (a.lat * Math.PI) / 180;
  const p2 = (b.lat * Math.PI) / 180;
  const dp = ((b.lat - a.lat) * Math.PI) / 180;
  const dl = ((b.lng - a.lng) * Math.PI) / 180;
  const x = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
}

export function insideCircle(point: LatLng, center: LatLng, radiusM: number): boolean {
  return distanceM(point, center) <= radiusM;
}

/** Ring of [lng, lat] pairs, closed, for a Mappls polygon. */
export function circlePolygon(center: LatLng, radiusM: number, steps = 64): [number, number][] {
  const mLng = M_PER_DEG * Math.cos((center.lat * Math.PI) / 180);
  const coords: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const b = (i / steps) * Math.PI * 2;
    coords.push([
      center.lng + (Math.sin(b) * radiusM) / mLng,
      center.lat + (Math.cos(b) * radiusM) / M_PER_DEG,
    ]);
  }
  return coords;
}

export function fenceFitPoints(center: LatLng, radiusM: number): LatLng[] {
  const mLng = M_PER_DEG * Math.cos((center.lat * Math.PI) / 180);
  return [
    { lat: center.lat + radiusM / M_PER_DEG, lng: center.lng },
    { lat: center.lat - radiusM / M_PER_DEG, lng: center.lng },
    { lat: center.lat, lng: center.lng + radiusM / mLng },
    { lat: center.lat, lng: center.lng - radiusM / mLng },
  ];
}

const EMPTY_CENTER: LatLng = { lat: 28.6139, lng: 77.209 };

/**
 * Fit `points` into the padded view. A lone point uses a 2 km span so the
 * marker is not a degenerate zoom. North is up.
 */
/**
 * `maxSpanM` keeps a wide fleet from shrinking nearby circles to a dot.
 * The view stays centred on `focus` (or the points' middle).
 */
export function createProjector(
  points: LatLng[],
  width: number,
  height: number,
  pad: Padding,
  focus?: { point?: LatLng; maxSpanM?: number },
): Projector {
  const src = points.length ? points : [EMPTY_CENTER];
  const midLat = src.reduce((s, p) => s + p.lat, 0) / src.length;
  const midLng = src.reduce((s, p) => s + p.lng, 0) / src.length;
  const mLng = M_PER_DEG * Math.cos((midLat * Math.PI) / 180);
  const xy = src.map((p) => ({
    x: (p.lng - midLng) * mLng,
    y: (p.lat - midLat) * M_PER_DEG,
  }));
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of xy) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  let spanX = Math.max(maxX - minX, 2000);
  let spanY = Math.max(maxY - minY, 2000);
  let cx = (minX + maxX) / 2;
  let cy = (minY + maxY) / 2;
  const cap = focus?.maxSpanM;
  if (cap && (spanX > cap || spanY > cap)) {
    const origin = focus?.point;
    if (origin) {
      cx = (origin.lng - midLng) * mLng;
      cy = (origin.lat - midLat) * M_PER_DEG;
    }
    spanX = cap;
    spanY = cap;
  }
  minX = cx - spanX / 2;
  maxX = cx + spanX / 2;
  minY = cy - spanY / 2;
  maxY = cy + spanY / 2;
  const growX = (maxX - minX) * 0.08;
  const growY = (maxY - minY) * 0.08;
  minX -= growX;
  maxX += growX;
  minY -= growY;
  maxY += growY;

  const innerW = Math.max(1, width - pad.left - pad.right);
  const innerH = Math.max(1, height - pad.top - pad.bottom);
  const scale = Math.min(innerW / (maxX - minX), innerH / (maxY - minY));
  const usedW = (maxX - minX) * scale;
  const usedH = (maxY - minY) * scale;
  const ox = pad.left + (innerW - usedW) / 2;
  const oy = pad.top + (innerH - usedH) / 2;

  return {
    project: (p) => {
      const x = (p.lng - midLng) * mLng;
      const y = (p.lat - midLat) * M_PER_DEG;
      return { x: ox + (x - minX) * scale, y: oy + (maxY - y) * scale };
    },
    unproject: (x, y) => ({
      lng: midLng + (minX + (x - ox) / scale) / mLng,
      lat: midLat + (maxY - (y - oy) / scale) / M_PER_DEG,
    }),
    metersToPx: (meters) => meters * scale,
  };
}
