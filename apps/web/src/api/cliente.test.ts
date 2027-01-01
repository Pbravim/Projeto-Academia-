import { describe, expect, it, vi } from 'vitest';

import { criarCliente, ErroDaApi } from './cliente';

const resposta = (status: number, corpo: unknown = {}) => new Response(JSON.stringify(corpo), { status });

describe('cliente da API', () => {
  it('login manda e-mail (sem espaços) e senha e devolve os tokens', async () => {
    const buscar = vi.fn(async (_url: string, _init?: RequestInit) => resposta(200, { accessToken: 'a', refreshToken: 'r' }));
    const tokens = await criarCliente('https://api.exemplo/api/v1/', buscar).login('  ana@x.com ', 'segredo');
    expect(tokens).toEqual({ accessToken: 'a', refreshToken: 'r' });
    const [url, init] = buscar.mock.calls[0];
    expect(url).toBe('https://api.exemplo/api/v1/auth/login');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ email: 'ana@x.com', password: 'segredo' });
  });

  it('conta atual manda o token de acesso no cabeçalho', async () => {
    const buscar = vi.fn(async (_url: string, _init?: RequestInit) => resposta(200, { id: 'u' }));
    await criarCliente('/api/v1', buscar).contaAtual('tok');
    const [url, init] = buscar.mock.calls[0];
    expect(url).toBe('/api/v1/auth/me');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('renovar manda o token de renovação', async () => {
    const buscar = vi.fn(async (_url: string, _init?: RequestInit) => resposta(200, { accessToken: 'a2', refreshToken: 'r2' }));
    await expect(criarCliente('/api/v1', buscar).renovar('r1')).resolves.toEqual({ accessToken: 'a2', refreshToken: 'r2' });
    expect(JSON.parse(String(buscar.mock.calls[0][1]?.body))).toEqual({ refreshToken: 'r1' });
  });

  it('resposta de erro vira ErroDaApi com o status', async () => {
    const api = criarCliente('/api/v1', async () => resposta(401));
    await expect(api.login('a@x.com', 'x')).rejects.toMatchObject({ name: 'ErroDaApi', status: 401 });
  });

  it('falha de rede vira ErroDaApi com status 0', async () => {
    const api = criarCliente('/api/v1', async () => { throw new TypeError('fetch failed'); });
    const erro = await api.login('a@x.com', 'x').catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ErroDaApi);
    expect((erro as ErroDaApi).status).toBe(0);
  });
});
