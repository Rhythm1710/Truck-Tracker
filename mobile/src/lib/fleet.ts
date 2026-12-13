import type { Status } from '../theme';
import { statusFromPosition, type Position, type TruckSummary } from './types';

export interface FleetCounts {
  running: number;
  idle: number;
  stopped: number;
  offline: number;
  total: number;
}

export function fleetCounts(trucks: { latest?: Position }[]): FleetCounts {
  const counts: FleetCounts = { running: 0, idle: 0, stopped: 0, offline: 0, total: 0 };
  for (const truck of trucks) {
    counts.total += 1;
    const status = statusFromPosition(truck.latest);
    if (status === 'Running') counts.running += 1;
    else if (status === 'Idle') counts.idle += 1;
    else if (status === 'Stopped') counts.stopped += 1;
    else counts.offline += 1;
  }
  return counts;
}

/**
 * List subtitle. Make is Device.label.
 * Running adds speed, idle adds "engine on", stopped and offline are the make only.
 */
export function truckSubtitle(
  label: string | undefined,
  status: Status,
  speed: number,
): string | null {
  const make = label?.trim() ?? '';
  if (status === 'Running') {
    const spd = `${Math.round(speed)} km/h`;
    return make ? `${make} \u00b7 ${spd}` : spd;
  }
  if (status === 'Idle') {
    return make ? `${make} \u00b7 engine on` : 'engine on';
  }
  return make || null;
}

export function makeAndPlace(label: string | undefined, place: string | null): string | null {
  const make = label?.trim() ?? '';
  if (make && place) return `${make} \u00b7 ${place}`;
  return make || place || null;
}

export function truckById(trucks: TruckSummary[] | undefined, id: string | null): TruckSummary | undefined {
  if (!id || !trucks) return undefined;
  return trucks.find((truck) => truck.device.id === id);
}
