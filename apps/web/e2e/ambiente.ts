/** Ambiente descartável da suíte no navegador. Nada aqui é segredo: banco local e chaves de teste. */
export const PORTA_API = Number(process.env.E2E_PORTA_API ?? 3100);
export const PORTA_WEB = Number(process.env.E2E_PORTA_WEB ?? 5180);
export const BANCO = process.env.E2E_DATABASE_URL
  ?? 'postgresql://academia:academia@localhost:5433/academia_web?schema=public&connection_limit=10';
export const CHAVE_JWT = 'e2e-web-acesso-' + 'x'.repeat(32);
export const URL_API = `http://localhost:${PORTA_API}`;
export const URL_WEB = `http://localhost:${PORTA_WEB}`;
