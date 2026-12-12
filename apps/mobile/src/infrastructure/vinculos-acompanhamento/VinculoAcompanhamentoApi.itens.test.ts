import { describe, expect, it, vi } from 'vitest';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';

import { VinculoAcompanhamentoApi, VinculoAcompanhamentoApiError } from './VinculoAcompanhamentoApi';

const base = 'https://api.example.test/api/v1/vinculos-acompanhamento';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('VinculoAcompanhamentoApi · compartilhamento por item', () => {
  it('usa as rotas do aluno por item, sem cache, com a revisão só para avaliação', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => json({ itens: [], proximoCursor: null }));
    const api = new VinculoAcompanhamentoApi('https://api.example.test/api/v1', async () => 'token', fetchFn);

    await api.listarItensCompartilhaveis('v/1', 'cur+so');
    expect(fetchFn).toHaveBeenLastCalledWith(`${base}/aluno/v%2F1/compartilhamentos/itens?cursor=cur%2Bso`,
      expect.objectContaining({ method: 'GET', headers: { Authorization: 'Bearer token', 'Cache-Control': 'no-store' } }));

    fetchFn.mockResolvedValueOnce(json({ tipo: 'avaliacao', id: 'a/1', compartilhado: true, revisao: 2 }));
    await expect(api.concederItem('v/1', 'avaliacao', 'a/1', 2)).resolves.toMatchObject({ revisao: 2 });
    expect(fetchFn).toHaveBeenLastCalledWith(`${base}/aluno/v%2F1/compartilhamentos/itens/avaliacao/a%2F1`,
      expect.objectContaining({ method: 'PUT', body: JSON.stringify({ revisao: 2 }) }));

    fetchFn.mockResolvedValueOnce(json({ tipo: 'foto', id: 'f1', compartilhado: true, revisao: null }));
    await api.concederItem('v/1', 'foto', 'f1');
    expect(fetchFn).toHaveBeenLastCalledWith(`${base}/aluno/v%2F1/compartilhamentos/itens/foto/f1`,
      expect.objectContaining({ method: 'PUT', body: '{}' }));

    fetchFn.mockResolvedValueOnce(json({ tipo: 'foto', id: 'f1', compartilhado: false, revisao: null }));
    await api.revogarItem('v/1', 'foto', 'f1');
    expect(fetchFn).toHaveBeenLastCalledWith(`${base}/aluno/v%2F1/compartilhamentos/itens/foto/f1`,
      expect.objectContaining({ method: 'DELETE', body: undefined }));
  });

  it('lê pelo escopo do destinatário e expõe o status para distinguir perda de acesso', async () => {
    const fetchFn = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ itens: [], proximoCursor: null }))
      .mockResolvedValueOnce(json({ id: 'a1', revisao: 1 }))
      .mockResolvedValueOnce(new Response(new Uint8Array([9, 8]), { status: 200, headers: { 'Content-Type': 'image/png; charset=binary' } }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 401 }));
    const api = new VinculoAcompanhamentoApi('https://api.example.test/api/v1', async () => 'token', fetchFn);

    await api.listarItensCompartilhados('v1');
    expect(fetchFn).toHaveBeenLastCalledWith(`${base}/personal/v1/compartilhamentos/itens`, expect.objectContaining({ method: 'GET' }));
    await api.lerAvaliacaoCompartilhada('v1', 'a1');
    expect(fetchFn).toHaveBeenLastCalledWith(`${base}/personal/v1/compartilhamentos/itens/avaliacoes/a1`, expect.anything());
    await expect(api.abrirFotoCompartilhada('v1', 'f/1')).resolves.toEqual({ tipo: 'image/png', bytes: new Uint8Array([9, 8]) });
    expect(fetchFn).toHaveBeenLastCalledWith(`${base}/personal/v1/compartilhamentos/itens/fotos/f%2F1`,
      expect.objectContaining({ headers: { Authorization: 'Bearer token', 'Cache-Control': 'no-store' } }));
    const negado = await api.abrirFotoCompartilhada('v1', 'f1').catch((erro: unknown) => erro);
    expect(negado).toBeInstanceOf(VinculoAcompanhamentoApiError);
    expect(negado).toMatchObject({ status: 404, message: 'Vínculo de acompanhamento indisponível' });
    await expect(api.listarItensCompartilhados('v1')).rejects.toBeInstanceOf(NotAuthenticatedError);
  });
});
