/**
 * Display formatting for the v2 screens.
 * Rules that the spec left open are named in the function comments.
 */

const COMPASS_SHORT = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
const COMPASS_LONG = [
  'North', 'North-east', 'East', 'South-east',
  'South', 'South-west', 'West', 'North-west',
] as const;

function compassIndex(heading: number): number {
  const deg = ((heading % 360) + 360) % 360;
  return Math.round(deg / 45) % 8;
}

/** Map strip: "NE". */
export function headingShort(heading: number | undefined): string {
  if (heading == null || Number.isNaN(heading)) return '—';
  return COMPASS_SHORT[compassIndex(heading)];
}

/** Truck detail: "North-east". */
export function headingLong(heading: number | undefined): string {
  if (heading == null || Number.isNaN(heading)) return '—';
  return COMPASS_LONG[compassIndex(heading)];
}

/** Trip distances are kilometres to one decimal, including under 1 km. */
export function formatKm(meters: number): string {
  const km = (Number.isFinite(meters) ? meters : 0) / 1000;
  return (Math.round(km * 10) / 10).toFixed(1);
}

export function formatSpeed(kmh: number | undefined): string {
  if (kmh == null || Number.isNaN(kmh)) return '0';
  return String(Math.round(kmh));
}

/**
 * Under an hour: "18 min".
 * Otherwise "3h 09m". An exact hour is "2h".
 */
export function formatDuration(sec: number): string {
  const mins = Math.max(0, Math.round((Number.isFinite(sec) ? sec : 0) / 60));
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  if (rem === 0) return `${hours}h`;
  return `${hours}h ${String(rem).padStart(2, '0')}m`;
}

export function formatRadius(meters: number): string {
  const n = Math.max(0, Math.round(Number.isFinite(meters) ? meters : 0));
  return `${n} m radius`;
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function clockParts(d: Date): { hm: string; ap: 'AM' | 'PM' } {
  let h = d.getHours();
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  const hm = `${h}:${String(d.getMinutes()).padStart(2, '0')}`;
  return { hm, ap };
}

export function formatClock(iso: string): string {
  const { hm, ap } = clockParts(new Date(iso));
  return `${hm} ${ap}`;
}

/**
 * "9:20 – 11:05 AM" when both times share a meridiem,
 * "11:05 AM – 2:14 PM" when they don't.
 */
export function formatTimeRange(startIso: string, endIso: string): string {
  const a = clockParts(new Date(startIso));
  const b = clockParts(new Date(endIso));
  if (a.ap === b.ap) return `${a.hm} \u2013 ${b.hm} ${b.ap}`;
  return `${a.hm} ${a.ap} \u2013 ${b.hm} ${b.ap}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export type TripRange = 'today' | 'yesterday' | 'week';

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/**
 * Filter on the item's start, in local time.
 * "Last 7 days" is today plus the six calendar days before it.
 */
export function inRange(iso: string, range: TripRange, now = new Date()): boolean {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return false;
  const today = startOfDay(now);
  const day = 24 * 60 * 60 * 1000;
  if (range === 'today') return t >= today && t < today + day;
  if (range === 'yesterday') return t >= today - day && t < today;
  return t >= today - 6 * day && t < today + day;
}

export function dayLabel(iso: string, now = new Date()): string {
  if (inRange(iso, 'today', now)) return 'Today';
  if (inRange(iso, 'yesterday', now)) return 'Yesterday';
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export function distanceHeadline(range: TripRange): string {
  if (range === 'today') return 'Distance today';
  if (range === 'yesterday') return 'Distance yesterday';
  return 'Distance last 7 days';
}
