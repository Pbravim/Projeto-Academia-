import { afterEach, describe, expect, it, vi } from 'vitest';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';

import { CodigosTreinoApi } from './CodigosTreinoApi';

const resposta = (status: number, corpo?: unknown) =>
  ({ status, ok: status < 300, json: async () => corpo }) as Response;

const montar = (fetchFn: typeof fetch) => new CodigosTreinoApi('http://api', async () => 'token', fetchFn);

describe('CodigosTreinoApi', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('usa as quatro rotas com o token', async () => {
    const fetchFn = vi.fn().mockResolvedValue(resposta(200, { ok: 1 }));
    const api = montar(fetchFn);

    await api.gerar('{"a":1}');
    await api.listar();
    await api.abrir('ABCDEF23');
    await api.cancelar('ABCDEF23');

    expect(fetchFn.mock.calls.map(([url, o]) => [o.method, url])).toEqual([
      ['POST', 'http://api/codigos-treino'],
      ['GET', 'http://api/codigos-treino'],
      ['GET', 'http://api/codigos-treino/ABCDEF23'],
      ['DELETE', 'http://api/codigos-treino/ABCDEF23'],
    ]);
    expect(fetchFn.mock.calls[0]![1]).toMatchObject({
      body: '{"a":1}',
      headers: { Authorization: 'Bearer token', 'Content-Type': 'application/json' },
    });
  });

  it('401 é sessão encerrada; outras recusas levam o status', async () => {
    await expect(montar(vi.fn().mockResolvedValue(resposta(401))).listar()).rejects.toBeInstanceOf(NotAuthenticatedError);
    await expect(montar(vi.fn().mockResolvedValue(resposta(429))).listar()).rejects.toMatchObject({ status: 429 });
  });

  it('desiste depois de 8 segundos', async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn(() => new Promise<Response>(() => undefined));
    const espera = expect(montar(fetchFn).listar()).rejects.toMatchObject({ status: 408 });
    await vi.advanceTimersByTimeAsync(8_000);
    await espera;
  });
});
