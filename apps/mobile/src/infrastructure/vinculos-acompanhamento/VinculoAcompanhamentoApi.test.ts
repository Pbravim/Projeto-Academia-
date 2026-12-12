import { describe, expect, it, vi } from 'vitest';

import { VinculoAcompanhamentoApi } from './VinculoAcompanhamentoApi';

describe('VinculoAcompanhamentoApi · compartilhamento de sessões', () => {
  it('envia autorização por vínculo e consultas sem cache com cursor codificado', async () => {
    const configuracao = { inicio: '2026-03-08', fim: '2026-03-08', fuso: 'America/New_York', revogadoEm: null };
    const fetchFn = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(configuracao), { status: 200 }));
    const api = new VinculoAcompanhamentoApi('https://api.example.test/api/v1', async () => 'token', fetchFn);

    await expect(api.consultarCompartilhamento('vinculo/a')).resolves.toBeNull();
    expect(fetchFn).toHaveBeenLastCalledWith(
      'https://api.example.test/api/v1/vinculos-acompanhamento/aluno/vinculo%2Fa/compartilhamentos/sessoes',
      expect.objectContaining({ method: 'GET', headers: { Authorization: 'Bearer token', 'Cache-Control': 'no-store' } }),
    );

    await api.concederCompartilhamento('vinculo/a', { inicio: '2026-03-08', fim: '2026-03-08', fuso: 'America/New_York' });
    expect(fetchFn).toHaveBeenLastCalledWith(
      'https://api.example.test/api/v1/vinculos-acompanhamento/aluno/vinculo%2Fa/compartilhamentos/sessoes',
      expect.objectContaining({
        method: 'PUT',
        headers: { Authorization: 'Bearer token', 'Cache-Control': 'no-store', 'Content-Type': 'application/json' },
        body: JSON.stringify({ inicio: '2026-03-08', fim: '2026-03-08', fuso: 'America/New_York' }),
      }),
    );

    fetchFn.mockResolvedValueOnce(new Response(JSON.stringify({ autorizado: false, periodo: null, sessoes: [], proximoCursor: null }), { status: 200 }));
    await api.listarSessoesCompartilhadas('vinculo', 'eyJzY29wZSI6Im9ubHkifQ==');
    expect(fetchFn).toHaveBeenLastCalledWith(
      'https://api.example.test/api/v1/vinculos-acompanhamento/personal/vinculo/compartilhamentos/sessoes?cursor=eyJzY29wZSI6Im9ubHkifQ%3D%3D',
      expect.objectContaining({ method: 'GET', headers: { Authorization: 'Bearer token', 'Cache-Control': 'no-store' } }),
    );
  });

  it('aceita 204 vazio ao revogar sem concessão e exige JSON nos demais endpoints', async () => {
    const fetchFn = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    const api = new VinculoAcompanhamentoApi('https://api.example.test/api/v1', async () => 'token', fetchFn);

    await expect(api.revogarCompartilhamento('vinculo')).resolves.toBeNull();
    expect(fetchFn).toHaveBeenLastCalledWith(
      'https://api.example.test/api/v1/vinculos-acompanhamento/aluno/vinculo/compartilhamentos/sessoes',
      expect.objectContaining({ method: 'DELETE', headers: { Authorization: 'Bearer token', 'Cache-Control': 'no-store' } }),
    );
    await expect(api.consultar('aluno')).rejects.toThrow('Unexpected end of JSON input');
  });
});
