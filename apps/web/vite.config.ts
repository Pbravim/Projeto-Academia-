import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

import { conferirEnderecoDaApi } from './src/api/endereco';

/** Interrompe a build de produção cuja URL da API não serviria fora desta máquina. */
const enderecoDaApi: Plugin = {
  name: 'academia:endereco-da-api',
  apply: 'build',
  configResolved({ mode, env, logger }) {
    if (mode !== 'production') return;
    const { erro, aviso } = conferirEnderecoDaApi(env.VITE_API_URL);
    if (erro) throw new Error(erro);
    if (aviso) logger.warn(aviso);
  },
};

// Em desenvolvimento o painel fala com a API pelo mesmo endereço (/api), via
// proxy: não precisa de CORS. Em produção, VITE_API_URL aponta para a API.
export default defineConfig({
  plugins: [react(), enderecoDaApi],
  server: {
    port: 5173,
    proxy: { '/api': { target: process.env.API_PROXY_TARGET ?? 'http://localhost:3000', changeOrigin: true } },
  },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
