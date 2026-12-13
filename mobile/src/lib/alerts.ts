/**
 * Short labels for the alerts list. Kept out of the screen so the wording
 * can be tested without rendering React Native.
 */
import type { AlertDetails } from './types';

export function alertTitle(type: string, details: AlertDetails | undefined): string {
  const name = details?.geofenceName || 'area';
  switch (type) {
    case 'geofence_enter':
      return `Entered ${name}`;
    case 'geofence_exit':
      return `Left ${name}`;
    case 'idle':
      return 'Idling';
    case 'overspeed':
      return 'Over speed';
    default:
      return 'Alert';
  }
}

export function alertBody(
  type: string,
  details: AlertDetails | undefined,
  plate: string | undefined,
): string {
  const who = plate || 'Truck';
  switch (type) {
    case 'idle':
      if (details?.speedFallback) {
        return `${who} · not moving, speed near 0 (no ignition flag)`;
      }
      return `${who} · engine on, not moving`;
    case 'overspeed': {
      const speed = details?.speed != null ? `${Math.round(details.speed)} km/h` : 'too fast';
      const limit = details?.limitKmh != null ? ` · limit ${Math.round(details.limitKmh)}` : '';
      return `${who} · ${speed}${limit}`;
    }
    default:
      return who;
  }
}
