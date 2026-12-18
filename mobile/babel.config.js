module.exports = {
  presets: ['module:@react-native/babel-preset'],
  plugins: [
    // Inlines values from mobile/.env at bundle time via `import ... from '@env'`.
    // Pure JS: changing .env needs a Metro restart with --reset-cache, not a
    // native rebuild. See .env.example for the keys.
    [
      'module:react-native-dotenv',
      {
        moduleName: '@env',
        path: '.env',
        // Only these keys may be imported from '@env'; anything else in .env
        // stays out of the JS bundle.
        allowlist: ['API_BASE', 'MAPPLS_REST_KEY', 'MAPPLS_CLIENT_ID', 'MAPPLS_CLIENT_SECRET'],
        safe: false,
        // Missing keys import as undefined; env.ts falls back to defaults.
        allowUndefined: true,
      },
    ],
  ],
};
