import { describe, expect, it, vi } from 'vitest';

import { criarApiDeAlunos } from './alunos';

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

describe('rotas de leitura dos alunos', () => {
  it('monta o endereço de cada consulta, só com GET', async () => {
    const buscar = vi.fn(async (_url: string, _init?: RequestInit) => json([]));
    const api = criarApiDeAlunos('/api/v1/', buscar);

    await api.vinculos();
    await api.sessoes('v1');
    await api.sessoes('v1', 'a+b=');
    await api.itensCompartilhados('v1');
    await api.itensCompartilhados('v1', 'c2');
    await api.avaliacaoCompartilhada('v1', 'a1');
    await api.avaliacoes('v1');
    await api.relatorios('v1');
    await api.planos('v1');
    await api.fichas('v/1');

    expect(buscar.mock.calls.map((c) => c[0])).toEqual([
      '/api/v1/vinculos-acompanhamento/personal',
      '/api/v1/vinculos-acompanhamento/personal/v1/compartilhamentos/sessoes',
      '/api/v1/vinculos-acompanhamento/personal/v1/compartilhamentos/sessoes?cursor=a%2Bb%3D',
      '/api/v1/vinculos-acompanhamento/personal/v1/compartilhamentos/itens',
      '/api/v1/vinculos-acompanhamento/personal/v1/compartilhamentos/itens?cursor=c2',
      '/api/v1/vinculos-acompanhamento/personal/v1/compartilhamentos/itens/avaliacoes/a1',
      '/api/v1/avaliacoes/vinculos/v1/consulta/personal',
      '/api/v1/relatorios-ciclo/vinculos/v1',
      '/api/v1/prescricoes/planos/publicados?vinculoId=v1',
      '/api/v1/prescricoes/vinculos/v%2F1',
    ]);
    expect(buscar.mock.calls.every((c) => !c[1]?.method)).toBe(true);
  });

  it('repassa a recusa da API', async () => {
    const api = criarApiDeAlunos('/api/v1', async () => json({ message: 'Vínculo ativo não encontrado.' }, 404));
    await expect(api.relatorios('v1')).rejects.toMatchObject({ status: 404, message: 'Vínculo ativo não encontrado.' });
  });
});
