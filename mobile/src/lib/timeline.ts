import type { Stop, Trip } from './types';
import { formatDuration, inRange, type TripRange } from './format';

export type TimelineItem =
  | { kind: 'trip'; id: string; at: number; trip: Trip }
  | { kind: 'stop'; id: string; at: number; stop: Stop };

/** Newest end-time first. A stop wins a tie with a trip at the same instant. */
export function mergeTimeline(trips: Trip[], stops: Stop[]): TimelineItem[] {
  const items: TimelineItem[] = [
    ...trips.map((trip) => ({
      kind: 'trip' as const,
      id: trip.id,
      at: Date.parse(trip.end),
      trip,
    })),
    ...stops.map((stop) => ({
      kind: 'stop' as const,
      id: stop.id,
      at: Date.parse(stop.end || stop.start),
      stop,
    })),
  ];
  return items.sort((a, b) => {
    if (b.at !== a.at) return b.at - a.at;
    if (a.kind !== b.kind) return a.kind === 'stop' ? -1 : 1;
    return 0;
  });
}

export function filterByStart<T extends { start: string }>(
  items: T[],
  range: TripRange,
  now = new Date(),
): T[] {
  return items.filter((item) => inRange(item.start, range, now));
}

export function rangeSummary(trips: Trip[], stops: Stop[]) {
  return {
    trips: trips.length,
    stops: stops.length,
    distanceM: trips.reduce((sum, trip) => sum + (Number.isFinite(trip.distanceM) ? trip.distanceM : 0), 0),
    drivingSec: trips.reduce((sum, trip) => sum + (Number.isFinite(trip.durationSec) ? trip.durationSec : 0), 0),
  };
}

const MATCH_MS = 5 * 60 * 1000;

/**
 * Notes under the two trip-detail points. A stop matches when its edge is
 * within five minutes of the trip's start or end.
 */
export function tripNotes(trip: Trip, stops: Stop[]): { start: string; end: string } {
  const startMs = Date.parse(trip.start);
  const endMs = Date.parse(trip.end);
  const before = stops
    .filter((stop) => Math.abs(Date.parse(stop.end) - startMs) < MATCH_MS)
    .sort((a, b) => Date.parse(b.end) - Date.parse(a.end))[0];
  const after = stops
    .filter((stop) => Math.abs(Date.parse(stop.start) - endMs) < MATCH_MS)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0];

  const start = before ? `After a ${formatDuration(before.durationSec)} stop` : 'Departed';
  let end = 'Arrived';
  if (after?.open) end = `Stopped ${formatDuration(after.durationSec)}, still here`;
  else if (after) end = `Stopped ${formatDuration(after.durationSec)}`;
  else if (trip.open) end = 'Still on this trip';
  return { start, end };
}

export function lookback(days: number) {
  const to = new Date();
  const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
  return { from: from.toISOString(), to: to.toISOString() };
}

export function latestTrip(trips: Trip[] | undefined): Trip | undefined {
  if (!trips?.length) return undefined;
  return [...trips].sort((a, b) => Date.parse(b.end) - Date.parse(a.end))[0];
}
