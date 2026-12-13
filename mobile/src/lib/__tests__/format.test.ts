import { describe, expect, it } from '@jest/globals';
import {
  dayLabel,
  formatDuration,
  formatKm,
  formatTimeRange,
  headingLong,
  headingShort,
  inRange,
} from '../format';
import { createProjector, distanceM, insideCircle } from '../geo';
import { fleetCounts, truckSubtitle } from '../fleet';
import { formatPlace } from '../places';
import { filterByStart, mergeTimeline, rangeSummary, tripNotes } from '../timeline';
import { formatRelativeTime, type Stop, type Trip } from '../types';

describe('headings', () => {
  it('uses the short compass on the map and the long form on detail', () => {
    expect(headingShort(45)).toBe('NE');
    expect(headingLong(45)).toBe('North-east');
    expect(headingShort(0)).toBe('N');
    expect(headingShort(undefined)).toBe('—');
  });
});

describe('formatKm and duration', () => {
  it('shows one decimal kilometre', () => {
    expect(formatKm(142600)).toBe('142.6');
    expect(formatKm(190800)).toBe('190.8');
  });

  it('compacts hours and minutes', () => {
    expect(formatDuration(18 * 60)).toBe('18 min');
    expect(formatDuration(3 * 3600 + 9 * 60)).toBe('3h 09m');
    expect(formatDuration(2 * 3600)).toBe('2h');
  });
});

describe('clock range', () => {
  it('drops the first meridiem when both times share one', () => {
    const start = new Date(2026, 11, 13, 9, 20).toISOString();
    const end = new Date(2026, 11, 13, 11, 5).toISOString();
    expect(formatTimeRange(start, end)).toBe('9:20 – 11:05 AM');
  });

  it('keeps both meridiems when they differ', () => {
    const start = new Date(2026, 11, 13, 11, 5).toISOString();
    const end = new Date(2026, 11, 13, 14, 14).toISOString();
    expect(formatTimeRange(start, end)).toBe('11:05 AM – 2:14 PM');
  });
});

describe('trip ranges', () => {
  const now = new Date(2026, 11, 13, 15, 0, 0);

  it('filters on the local start', () => {
    const today = new Date(2026, 11, 13, 8, 10).toISOString();
    const yesterday = new Date(2026, 11, 12, 18, 0).toISOString();
    const older = new Date(2026, 11, 1, 8, 0).toISOString();
    expect(inRange(today, 'today', now)).toBe(true);
    expect(inRange(yesterday, 'today', now)).toBe(false);
    expect(inRange(yesterday, 'yesterday', now)).toBe(true);
    expect(inRange(today, 'week', now)).toBe(true);
    expect(inRange(older, 'week', now)).toBe(false);
    expect(dayLabel(today, now)).toBe('Today');
    expect(dayLabel(yesterday, now)).toBe('Yesterday');
  });
});

describe('timeline', () => {
  const trip = (id: string, start: string, end: string): Trip => ({
    id,
    deviceId: 'd',
    start,
    end,
    startLat: 1,
    startLng: 2,
    endLat: 3,
    endLng: 4,
    distanceM: 1000,
    durationSec: 60,
    maxSpeed: 10,
    avgSpeed: 5,
    open: false,
  });
  const stop = (id: string, start: string, end: string, open = false): Stop => ({
    id,
    deviceId: 'd',
    start,
    end,
    lat: 1,
    lng: 2,
    durationSec: 120,
    open,
  });

  it('orders by end time, with a stop ahead of a trip on a tie', () => {
    const items = mergeTimeline(
      [trip('t1', '2026-12-13T08:00:00Z', '2026-12-13T09:00:00Z')],
      [stop('s1', '2026-12-13T09:00:00Z', '2026-12-13T09:00:00Z', true)],
    );
    expect(items.map((item) => item.id)).toEqual(['s1', 't1']);
  });

  it('sums only the trips passed in', () => {
    const summary = rangeSummary(
      [trip('a', '2026-12-13T08:00:00Z', '2026-12-13T09:00:00Z')],
      [stop('b', '2026-12-13T09:00:00Z', '2026-12-13T10:00:00Z')],
    );
    expect(summary).toEqual({ trips: 1, stops: 1, distanceM: 1000, drivingSec: 60 });
  });

  it('matches a stop within five minutes of the trip edge', () => {
    const moving = trip('t', '2026-12-13T09:00:00Z', '2026-12-13T11:00:00Z');
    const before = stop('s', '2026-12-13T08:00:00Z', '2026-12-13T09:02:00Z');
    before.durationSec = 6300;
    const notes = tripNotes(moving, [before]);
    expect(notes.start).toBe('After a 1h 45m stop');
    expect(notes.end).toBe('Arrived');
  });

  it('filters the merged inputs on start', () => {
    const now = new Date(2026, 11, 13, 15, 0, 0);
    const kept = filterByStart(
      [trip('t', new Date(2026, 11, 13, 8, 0).toISOString(), new Date(2026, 11, 13, 9, 0).toISOString())],
      'today',
      now,
    );
    expect(kept).toHaveLength(1);
  });
});

describe('map span cap', () => {
  it('keeps a far point outside a tight focus window', () => {
    const proj = createProjector(
      [{ lat: 0, lng: 0 }, { lat: 1, lng: 1 }],
      400,
      400,
      { top: 0, right: 0, bottom: 0, left: 0 },
      { point: { lat: 0, lng: 0 }, maxSpanM: 2000 },
    );
    const origin = proj.project({ lat: 0, lng: 0 });
    const far = proj.project({ lat: 1, lng: 1 });
    expect(Math.hypot(origin.x - 200, origin.y - 200)).toBeLessThan(30);
    expect(Math.hypot(far.x - origin.x, far.y - origin.y)).toBeGreaterThan(400);
  });
});

describe('geofence distance', () => {
  it('counts a truck inside the radius and not one outside', () => {
    const center = { lat: 30.3752, lng: 76.7821 };
    expect(insideCircle({ lat: 30.3753, lng: 76.7822 }, center, 300)).toBe(true);
    expect(distanceM(center, { lat: 30.38, lng: 76.79 })).toBeGreaterThan(300);
    expect(insideCircle({ lat: 30.38, lng: 76.79 }, center, 300)).toBe(false);
  });
});

describe('fleet copy', () => {
  const now = new Date().toISOString();
  const position = {
    deviceId: 'd',
    imei: '1',
    lat: 1,
    lng: 2,
    speed: 62,
    heading: 40,
    ignition: true,
    deviceAt: now,
    at: now,
  };

  it('counts moving trucks from statusFromPosition', () => {
    const counts = fleetCounts([
      { latest: position },
      { latest: { ...position, speed: 0 } },
      { latest: undefined },
    ]);
    expect(counts).toEqual({ running: 1, idle: 1, stopped: 0, offline: 1, total: 3 });
  });

  it('builds the list subtitle from the label', () => {
    expect(truckSubtitle('Tata 1613', 'Running', 62.2)).toBe('Tata 1613 · 62 km/h');
    expect(truckSubtitle('', 'Idle', 0)).toBe('engine on');
    expect(truckSubtitle('Tata 407', 'Stopped', 0)).toBe('Tata 407');
    expect(truckSubtitle('', 'Stopped', 0)).toBeNull();
  });
});

describe('places', () => {
  it('joins the road and the locality', () => {
    expect(formatPlace({ road: 'NH 44', suburb: 'Zirakpur' }, 'fallback')).toEqual({
      line: 'NH 44, Zirakpur',
      short: 'Zirakpur',
    });
    expect(formatPlace(undefined, '1.0000, 2.0000').line).toBe('1.0000, 2.0000');
  });
});

describe('formatRelativeTime', () => {
  it('capitalises just now', () => {
    const now = Date.parse('2026-12-13T10:00:00Z');
    expect(formatRelativeTime('2026-12-13T09:59:30Z', now)).toBe('Just now');
    expect(formatRelativeTime('2026-12-13T09:56:00Z', now)).toBe('4 min ago');
    expect(formatRelativeTime(undefined, now)).toBe('—');
  });
});
