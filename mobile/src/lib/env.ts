import { Platform } from 'react-native';
import {
  API_BASE as ENV_API_BASE,
  MAPPLS_REST_KEY,
  MAPPLS_CLIENT_ID,
  MAPPLS_CLIENT_SECRET,
} from '@env';

/**
 * Mobile runtime config.
 *
 * Values come from mobile/.env, inlined at bundle time by react-native-dotenv
 * (see babel.config.js and .env.example). After editing .env, restart Metro
 * with `--reset-cache`. Never commit mobile/.env.
 *
 * API_BASE falls back to the local dev server when unset:
 *   - Android emulator   → http://10.0.2.2:8080 (alias for the host machine)
 *   - iOS simulator      → http://localhost:8080 (shares the Mac's localhost)
 *   - Real device on LAN → set API_BASE=http://<your-mac-LAN-ip>:8080
 */
function clean(v: string | undefined): string {
  return (v ?? '').trim();
}

const devApiBase = Platform.select({
  android: 'http://10.0.2.2:8080',
  default: 'http://localhost:8080',
});

const restKey = clean(MAPPLS_REST_KEY);

export const env = {
  API_BASE: (clean(ENV_API_BASE) || devApiBase).replace(/\/+$/, ''),

  // Mappls issues one static key per project that serves both the map SDK and
  // the REST APIs, so the map SDK key is the REST key.
  MAPPLS_MAP_SDK_KEY: restKey,
  MAPPLS_REST_API_KEY: restKey,
  MAPPLS_CLIENT_ID: clean(MAPPLS_CLIENT_ID),
  MAPPLS_CLIENT_SECRET: clean(MAPPLS_CLIENT_SECRET),
};

export function assertEnv(): void {
  const missing: string[] = [];
  if (!env.MAPPLS_REST_API_KEY) missing.push('MAPPLS_REST_KEY');
  if (!env.MAPPLS_CLIENT_ID) missing.push('MAPPLS_CLIENT_ID');
  if (!env.MAPPLS_CLIENT_SECRET) missing.push('MAPPLS_CLIENT_SECRET');
  if (missing.length) {
    // Don't crash — log so dev can keep going against placeholder map.
    // eslint-disable-next-line no-console
    console.warn(`[env] missing Mappls keys: ${missing.join(', ')} — map will use fallback`);
  }
}
