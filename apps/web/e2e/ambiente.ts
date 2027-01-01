import { randomBytes } from 'node:crypto';

/** Ambiente descartável da suíte no navegador. Nada aqui é segredo: banco local e chaves de teste. */
export const PORTA_API = Number(process.env.E2E_PORTA_API ?? 3100);
export const PORTA_WEB = Number(process.env.E2E_PORTA_WEB ?? 5180);
// Os mesmos padrões do docker-compose.yml da raiz (POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_PORT).
const usuario = process.env.POSTGRES_USER ?? 'academia';
const acesso = process.env.POSTGRES_PASSWORD ?? usuario;
const porta = process.env.POSTGRES_PORT ?? '5433';
export const BANCO = process.env.E2E_DATABASE_URL
  ?? `postgresql://${usuario}:${acesso}@localhost:${porta}/academia_web?schema=public&connection_limit=10`;
// Sorteada a cada execução; fica no ambiente para os processos de teste, filhos deste, usarem a mesma.
process.env.E2E_CHAVE_JWT ??= randomBytes(32).toString('hex');
export const CHAVE_JWT = process.env.E2E_CHAVE_JWT;
export const URL_API = `http://localhost:${PORTA_API}`;
export const URL_WEB = `http://localhost:${PORTA_WEB}`;

/** A suíte apaga o banco: só aceita o `academia_web` desta máquina. */
export function exigirBancoDescartavel(): void {
  const { hostname, pathname } = new URL(BANCO);
  if (pathname !== '/academia_web' || !['localhost', '127.0.0.1'].includes(hostname)) {
    throw new Error('A suíte só usa (e apaga) o banco academia_web em localhost.');
  }
}
// Antes de qualquer servidor subir: o Playwright inicia a API antes do preparo global.
exigirBancoDescartavel();
