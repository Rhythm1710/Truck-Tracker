import { describe, expect, it } from '@jest/globals';
import { alertBody, alertTitle } from '../alerts';

describe('alertTitle', () => {
  it('names the fence on enter and exit', () => {
    expect(alertTitle('geofence_enter', { geofenceName: 'Yard' })).toBe('Entered Yard');
    expect(alertTitle('geofence_exit', { geofenceName: 'Yard' })).toBe('Left Yard');
    expect(alertTitle('geofence_enter', {})).toBe('Entered area');
  });

  it('labels idle and over-speed', () => {
    expect(alertTitle('idle', {})).toBe('Idling');
    expect(alertTitle('overspeed', {})).toBe('Over speed');
    expect(alertTitle('other', {})).toBe('Alert');
  });
});

describe('alertBody', () => {
  it('says when idle used the speed fallback', () => {
    expect(alertBody('idle', { speedFallback: true }, 'HR 55')).toBe(
      'HR 55 · not moving, speed near 0 (no ignition flag)',
    );
    expect(alertBody('idle', {}, 'HR 55')).toBe('HR 55 · engine on, not moving');
  });

  it('includes the speed and the limit', () => {
    expect(alertBody('overspeed', { speed: 96.4, limitKmh: 80 }, 'HR 55')).toBe(
      'HR 55 · 96 km/h · limit 80',
    );
  });
});
