/**
 * Guard: this is the monorepo root, not the Expo app. Running `npx expo start` here makes Expo treat
 * the whole repo as the app ("Unable to resolve ../../App") and generate a stray tsconfig.json.
 * Expo reads this file first and stops with a clear message instead.
 * The real app config is apps/app/app.config.ts.
 */
throw new Error(
  [
    '',
    'This is the repository root, not the app.',
    'Start the app with:   npm start            (from the repo root)',
    '              or:     cd apps/app; npx expo start',
    '',
  ].join('\n'),
);
