import { describe, expect, it, vi } from 'vitest';

import { criarApiDeSenha } from './senha';

const senhaFake = 'n'.repeat(12);

describe('rotas de recuperação de senha', () => {
  it('pede o código e redefine sem token, aceitando a resposta sem corpo', async () => {
    const buscar = vi.fn(async (_url: string, _init?: RequestInit) => new Response(null, { status: 204 }));
    const api = criarApiDeSenha('/api/v1/', buscar);
    await api.pedirCodigo('conta@example.test');
    await api.redefinir('conta@example.test', 'abc', senhaFake);
    expect(buscar.mock.calls.map(([url, init]) => [url, init!.method, JSON.parse(init!.body as string)])).toEqual([
      ['/api/v1/auth/senha/esqueci', 'POST', { email: 'conta@example.test' }],
      ['/api/v1/auth/senha/redefinir', 'POST', { email: 'conta@example.test', codigo: 'abc', novaSenha: senhaFake }],
    ]);
    for (const [, init] of buscar.mock.calls) expect(init!.headers).toEqual({ 'Content-Type': 'application/json' });
  });

  it('a recusa traz o status e o código da API; sem rede, status 0', async () => {
    const recusa = criarApiDeSenha('/api/v1', async () => new Response(JSON.stringify({ code: 'CODIGO_SENHA_INVALIDO', message: 'x' }), { status: 400 }));
    await expect(recusa.redefinir('a', 'b', 'c')).rejects.toMatchObject({ status: 400, code: 'CODIGO_SENHA_INVALIDO' });
    const semRede = criarApiDeSenha('/api/v1', async () => { throw new TypeError('rede'); });
    await expect(semRede.pedirCodigo('a')).rejects.toMatchObject({ status: 0 });
  });
});
