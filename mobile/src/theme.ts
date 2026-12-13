/**
 * Design tokens for the v2 "minimal" redesign.
 * One place for colour, type, spacing, radius, and shadow so later
 * design changes do not scatter through the screens.
 *
 * Login and OTP keep their layout and read these tokens.
 * Red is never a truck-status colour. Status is a dot plus a word.
 */
export const colors = {
  bg: '#FAF6F6',
  canvas: '#FAF6F6',
  card: '#FFFFFF',
  surface: '#FFFFFF',
  surfaceAlt: '#FAF6F6',

  ink: '#15131A',
  ink2: '#4A4652',
  mute: '#8E8A96',
  textPrimary: '#15131A',
  textSecondary: '#8E8A96',

  red: '#E5202E',
  redDeep: '#C2101D',
  primary: '#E5202E',
  primaryText: '#FFFFFF',

  line: '#F0EAEB',
  ghost: '#E8E1E2',
  handle: '#E8E2E3',
  border: '#E8E1E2',
  divider: '#F0EAEB',
  navInactive: '#9A96A2',

  statusRunning: '#1F9D55',
  statusIdle: '#D99400',
  statusStopped: '#6B6775',
  statusOffline: '#B4B0BB',

  mapBase: '#F1F1F4',
  park: '#E8F0EA',
  water: '#E0E9F3',

  redTint12: 'rgba(229,32,46,0.12)',
  redTint06: 'rgba(229,32,46,0.06)',
  white60: 'rgba(255,255,255,0.6)',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  '2xl': 24,
  '3xl': 32,
  '4xl': 40,
  '5xl': 56,
  '6xl': 64,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 18,
  '2xl': 24,
  card: 22,
  sheet: 28,
  sheetTop: 30,
  bar: 24,
  segment: 20,
  pill: 999,
} as const;

export const fontSize = {
  caption: 12,
  small: 13,
  body: 15,
  bodyLg: 16,
  subtitle: 18,
  title: 22,
  titleLg: 24,
  display: 28,
  /** Login title. Not part of the v2 screen set. */
  displayLg: 36,
} as const;

export const fontWeight = {
  regular: '400' as const,
  medium: '500' as const,
  semibold: '600' as const,
  bold: '700' as const,
};

/** Bundled DM Sans files. Android resolves the filename; iOS the PostScript name. */
export const font = {
  regular: 'DMSans-Regular',
  medium: 'DMSans-Medium',
  semibold: 'DMSans-SemiBold',
  bold: 'DMSans-Bold',
} as const;

/**
 * React Native draws a single shadow. Each token uses the larger of the
 * two layers in the spec.
 */
export const shadow = {
  card: {
    shadowColor: '#15131A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.05,
    shadowRadius: 24,
    elevation: 4,
  },
  dock: {
    shadowColor: '#15131A',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.08,
    shadowRadius: 30,
    elevation: 8,
  },
  sheet: {
    shadowColor: '#15131A',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.06,
    shadowRadius: 24,
    elevation: 12,
  },
} as const;

/** Senior-friendly minimum. The v2 spec uses 44. */
export const minTouchTarget = 44;

export type Status = 'Running' | 'Idle' | 'Stopped' | 'Offline';

export function dotColor(status: Status): string {
  switch (status) {
    case 'Running': return colors.statusRunning;
    case 'Idle': return colors.statusIdle;
    case 'Stopped': return colors.statusStopped;
    case 'Offline': return colors.statusOffline;
  }
}

/** @deprecated Prefer `dotColor`. Background pills are gone; `bg` is the card. */
export function colorForStatus(status: Status) {
  return { fg: dotColor(status), bg: colors.card };
}
