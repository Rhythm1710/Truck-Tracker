/**
 * Mappls SDK initialization.
 *
 * Call `initMappls()` exactly once at app startup, before any MapView mounts.
 * The Mappls RN SDK is loaded lazily (require) so the app still boots if the
 * native module isn't linked yet — `getMappls()` returns null in that case
 * and screens fall back to a placeholder view.
 *
 * Authentication: mappls-map-react-native v2 has no JS key setters. The map
 * authenticates from the <appId>.i.olf/.i.conf config files bundled in the
 * iOS app (Android: <appId>.a.olf/.a.conf in android/app). Those files are
 * tied to the bundle id / package name registered in the Mappls console.
 * Older SDKs (v1) exposed setMapSDKKey & co., so we still call them when
 * present, fed from mobile/.env via env.ts.
 */
import { Platform } from 'react-native';
import { env } from './env';

type MapplsGL = {
  setMapSDKKey?: (k: string) => void;
  setRestAPIKey?: (k: string) => void;
  setAtlasClientId?: (k: string) => void;
  setAtlasClientSecret?: (k: string) => void;
  isUsingRasterStyle?: () => Promise<boolean>;
  Logger?: { setLogCallback?: (cb: (log: { message: string; level: string; tag?: string }) => boolean) => void };
  MapView: React.ComponentType<any>;
  Camera: React.ComponentType<any>;
  PointAnnotation: React.ComponentType<any>;
  ShapeSource?: React.ComponentType<any>;
  FillLayer?: React.ComponentType<any>;
  LineLayer?: React.ComponentType<any>;
  UserLocation?: React.ComponentType<any>;
};

let cached: MapplsGL | null | undefined;

function load(): MapplsGL | null {
  if (cached !== undefined) return cached;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('mappls-map-react-native');
    cached = mod.default ?? mod;
  } catch {
    cached = null;
  }
  return cached!;
}

let initialized = false;

function hasLegacyKeySetters(gl: MapplsGL): boolean {
  return typeof gl.setMapSDKKey === 'function';
}

export function initMappls(): boolean {
  if (initialized) return true;
  const gl = load();
  if (!gl) {
    // eslint-disable-next-line no-console
    console.warn('[mappls] native module not available — map will use fallback');
    return false;
  }
  // The v2 SDK boots each MapView with a placeholder style before the Mappls
  // style arrives from the config-file auth; that first load logs
  // "loading style failed: unsupported URL" as an error even though the real
  // style then loads fine. Downgrade only that message so dev builds don't
  // show a red LogBox; every other Mappls log keeps its default handling.
  gl.Logger?.setLogCallback?.((log) => {
    if (log.message?.includes('loading style failed: unsupported URL')) {
      // eslint-disable-next-line no-console
      console.log('[mappls] placeholder style skipped (expected during setup)');
      return true;
    }
    return false;
  });
  try {
    if (hasLegacyKeySetters(gl)) {
      gl.setMapSDKKey!(env.MAPPLS_MAP_SDK_KEY);
      gl.setRestAPIKey?.(env.MAPPLS_REST_API_KEY);
      gl.setAtlasClientId?.(env.MAPPLS_CLIENT_ID);
      gl.setAtlasClientSecret?.(env.MAPPLS_CLIENT_SECRET);
      // eslint-disable-next-line no-console
      console.log('[mappls] initialised with JS keys (legacy SDK)');
    } else {
      // v2: credentials come from the bundled config files; nothing to set.
      // Probe the native module so a broken link shows up in the log now
      // rather than as a blank MapView later.
      gl.isUsingRasterStyle?.()
        .then((raster) => {
          // eslint-disable-next-line no-console
          console.log(`[mappls] SDK ready (${Platform.OS}, config-file auth, rasterStyle=${raster})`);
        })
        .catch((err: unknown) => {
          // eslint-disable-next-line no-console
          console.warn('[mappls] native module probe failed:', err);
        });
    }
    initialized = true;
    return true;
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[mappls] init failed:', err);
    return false;
  }
}

export function getMappls(): MapplsGL | null {
  const gl = load();
  return gl ?? null;
}

export function isMapplsReady(): boolean {
  if (!initialized) return false;
  // iOS authenticates from the bundled .i.olf/.i.conf config files.
  if (Platform.OS === 'ios') return true;
  // Android has no .a.olf/.a.conf in this repo yet, so only a legacy SDK with
  // JS keys can render; otherwise the styled grid stands in for the map,
  // still plotted from live coordinates.
  const gl = load();
  return !!gl && hasLegacyKeySetters(gl) && env.MAPPLS_MAP_SDK_KEY.length > 0;
}
