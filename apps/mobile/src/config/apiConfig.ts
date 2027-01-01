/**
 * Base URL of the backend API (NestJS, global prefix `api/v1`).
 *
 * Comes from `EXPO_PUBLIC_API_URL`, set per EAS profile in `eas.json`; the
 * localhost default only serves local development (docker-compose API). A
 * production build without a valid URL fails in `app.config.ts`. On a physical
 * device, localhost won't resolve to your machine — point this at the host's
 * LAN IP (e.g. http://192.168.x.x:3000/api/v1).
 */
export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000/api/v1';
