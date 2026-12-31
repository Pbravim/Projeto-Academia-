import { describe, expect, it, vi } from 'vitest';

import { criarApiDePrescricoes } from './prescricoes';

const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });

describe('API de prescrições', () => {
  it('lê o catálogo em /exercises e fica só com o global', async () => {
    const item = { name: 'Rosca', groupMuscle: 'Biceps, Antebraco', trackingType: null, isCustom: false, userId: null };
    const buscar = vi.fn(async () => resposta([
      { ...item, id: 'g' }, { ...item, id: 'p', isCustom: true, userId: 'u' }, { ...item, id: 'h', trackingType: 'hold' },
    ]));
    const catalogo = await criarApiDePrescricoes('/api/v1/', buscar).catalogo();
    expect(buscar).toHaveBeenCalledWith('/api/v1/exercises', {});
    expect(catalogo).toEqual([
      { id: 'g', nome: 'Rosca', tipo: 'reps_load', grupos: ['Biceps', 'Antebraco'] },
      { id: 'h', nome: 'Rosca', tipo: 'hold', grupos: ['Biceps', 'Antebraco'] },
    ]);
  });

  it('publica e atualiza por POST com o corpo em JSON', async () => {
    const buscar = vi.fn(async () => resposta({}));
    const api = criarApiDePrescricoes('/api/v1', buscar);
    const conteudo = { nome: 'A', exercicioIds: ['e'] };
    await api.publicar({ ...conteudo, id: 'i', vinculoId: 'v' });
    await api.atualizar('a/b', { ...conteudo, versaoBase: 2 });
    const post = (corpo: unknown) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), signal: expect.any(AbortSignal) });
    expect(buscar).toHaveBeenNthCalledWith(1, '/api/v1/prescricoes', post({ ...conteudo, id: 'i', vinculoId: 'v' }));
    expect(buscar).toHaveBeenNthCalledWith(2, '/api/v1/prescricoes/a%2Fb/versoes', post({ ...conteudo, versaoBase: 2 }));
  });

  it('leva a mensagem da recusa', async () => {
    const api = criarApiDePrescricoes('/api/v1', async () => resposta({ message: 'A ficha mudou.' }, 409));
    await expect(api.atualizar('f', { versaoBase: 1, nome: 'A', exercicioIds: ['e'] })).rejects.toMatchObject({ status: 409, message: 'A ficha mudou.' });
  });
});
