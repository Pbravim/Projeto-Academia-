import { randomBytes } from 'node:crypto';

import { defineConfig, devices } from '@playwright/test';

import { BANCO, CHAVE_JWT, PORTA_API, PORTA_WEB, URL_API, URL_WEB } from './e2e/ambiente';

/** Painel no Chrome do sistema contra a API real e um Postgres descartável (`academia_web`). */
export default defineConfig({
  testDir: './e2e',
  outputDir: './e2e/.resultados',
  globalSetup: './e2e/preparo.ts',
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    channel: 'chrome',
    baseURL: URL_WEB,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node -r ../web/e2e/sem-limite.cjs dist/apps/api/src/main.js',
      cwd: '../api',
      url: `${URL_API}/docs`,
      reuseExistingServer: false,
      // Definidas aqui para nada vir de um `.env` local.
      env: {
        DATABASE_URL: BANCO,
        JWT_ACCESS_SECRET: CHAVE_JWT,
        JWT_REFRESH_SECRET: randomBytes(32).toString('hex'),
        PORT: String(PORTA_API),
        CHAT_PUSH_ENABLED: 'false',
        EMAIL_VERIFICATION_RESEND_API_KEY: '',
        CADASTRO_PROFISSIONAL_REVISORES: '',
        PILOTO_PROFISSIONAL_EQUIPE: '',
      },
    },
    {
      command: `node ../../node_modules/vite/bin/vite.js --port ${PORTA_WEB} --strictPort`,
      url: URL_WEB,
      reuseExistingServer: false,
      env: { API_PROXY_TARGET: URL_API },
    },
  ],
});
