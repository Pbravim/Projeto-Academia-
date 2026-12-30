import { describe, expect, it, vi } from 'vitest';

import { criarApiDoPiloto } from './piloto';

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

describe('rotas da equipe do piloto', () => {
  it('lista as contas e pagina pelo cursor', async () => {
    const buscar = vi.fn(async (_url: string, _init?: RequestInit) => json({ contas: [], proximoCursor: 'c2' }));
    const api = criarApiDoPiloto('/api/v1/', buscar);

    await api.contas();
    await expect(api.contas('c1')).resolves.toEqual({ contas: [], proximoCursor: 'c2' });
    expect(buscar.mock.calls.map((c) => c[0])).toEqual([
      '/api/v1/piloto-profissional/equipe',
      '/api/v1/piloto-profissional/equipe?cursor=c1',
    ]);
  });

  it('libera com PUT e revoga com DELETE na conta', async () => {
    const buscar = vi.fn(async (_url: string, _init?: RequestInit) => json({ userId: 'u1', acessoLiberado: true }));
    const api = criarApiDoPiloto('/api/v1', buscar);

    await api.liberar('u1');
    await api.revogar('u1');
    expect(buscar.mock.calls).toEqual([
      ['/api/v1/piloto-profissional/equipe/u1', { method: 'PUT' }],
      ['/api/v1/piloto-profissional/equipe/u1', { method: 'DELETE' }],
    ]);
  });

  it('repassa a recusa da API', async () => {
    const api = criarApiDoPiloto('/api/v1', async () => json({ message: 'O cadastro profissional precisa estar aprovado.' }, 403));
    await expect(api.liberar('u1')).rejects.toMatchObject({ status: 403, message: 'O cadastro profissional precisa estar aprovado.' });
  });
});
