import { describe, expect, it, vi } from 'vitest';

import { CodigosTreino } from '../../../application/treinos/CodigosTreino';
import { CodigosTreinoApiError } from '../../../infrastructure/treinos/CodigosTreinoApi';
import { act, renderHook } from '../../../test/renderHook';

import type { CodigosTreinoDaTela } from './tipos';
import { useBuscarPorCodigo } from './useBuscarPorCodigo';
import { useCompartilharPorCodigo } from './useCompartilharPorCodigo';

const ativo = (codigo: string) => ({ codigo, nome: codigo, criadoEm: '2026-12-31T00:00:00Z', expiraEm: '2027-01-30T00:00:00Z' });

/** Caso de uso real sobre um servidor falso. */
function montar() {
  const conta = { id: 'c1' as string | null };
  let ouvinte = () => {};
  const client = {
    gerar: vi.fn().mockResolvedValue(ativo('NNNNNNNN')),
    listar: vi.fn().mockResolvedValue([ativo('AAAAAAAA'), ativo('BBBBBBBB')]),
    abrir: vi.fn().mockResolvedValue({ nome: 'x' }),
    cancelar: vi.fn().mockResolvedValue(undefined),
  };
  const deps: CodigosTreinoDaTela = {
    codigos: new CodigosTreino({
      exportarTreino: { execute: async () => ({ nomeArquivo: 'a.json', conteudo: '{"nome":"Peito","exercicios":[{"nome":"Supino"}]}' }) },
      contaAtual: () => conta.id,
      garantirConta: async () => conta.id,
      api: () => client,
    }),
    contaAtual: () => conta.id,
    aoMudarConta: (novo) => { ouvinte = novo; return () => {}; },
  };
  const entrar = async (id: string | null) => { await act(async () => { conta.id = id; ouvinte(); }); };
  return { deps, client, conta, entrar };
}

const flush = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };

describe('useCompartilharPorCodigo', () => {
  it('lista ao abrir, gera e cancela', async () => {
    const { deps, client } = montar();
    const { result } = await renderHook(() => useCompartilharPorCodigo('t1', deps.codigos));
    await flush();
    expect(result.current.ativos).toHaveLength(2);

    await act(async () => { await result.current.gerar(); });
    expect(result.current.gerado?.codigo).toBe('NNNNNNNN');
    expect(result.current.ativos?.[0]?.codigo).toBe('NNNNNNNN');

    await act(async () => { await result.current.cancelar('NNNNNNNN'); });
    expect(client.cancelar).toHaveBeenCalledWith('NNNNNNNN');
    expect(result.current.gerado).toBeNull();
    expect(result.current.ativos).toHaveLength(2);
  });

  it('409 mostra o limite; cancelar um que já venceu tira da lista', async () => {
    const { deps, client } = montar();
    client.gerar.mockRejectedValue(new CodigosTreinoApiError(409));
    client.cancelar.mockRejectedValue(new CodigosTreinoApiError(404));
    const { result } = await renderHook(() => useCompartilharPorCodigo('t1', deps.codigos));
    await flush();

    await act(async () => { await result.current.gerar(); });
    expect(result.current.erro).toBe('treinos.codigo.erros.limite');

    await act(async () => { await result.current.cancelar('AAAAAAAA'); });
    expect(result.current.erro).toBe('treinos.codigo.erros.nao_encontrado');
    expect(result.current.ativos?.map((i) => i.codigo)).toEqual(['BBBBBBBB']);
  });

  it('falha ao listar deixa tentar de novo', async () => {
    const { deps, client } = montar();
    client.listar.mockRejectedValueOnce(new TypeError('offline'));
    const { result } = await renderHook(() => useCompartilharPorCodigo('t1', deps.codigos));
    await flush();
    expect(result.current.ativos).toBeNull();
    expect(result.current.erro).toBe('treinos.codigo.erros.sem_internet');

    await act(async () => { await result.current.recarregar(); });
    expect(result.current.ativos).toHaveLength(2);
  });
});

describe('useBuscarPorCodigo', () => {
  it('normaliza, busca e entrega o documento como texto', async () => {
    const { deps, client } = montar();
    const onDocumento = vi.fn();
    const { result } = await renderHook(() => useBuscarPorCodigo(deps, onDocumento));

    await act(async () => { result.current.onChangeCodigo('abcd ef23'); });
    await act(async () => { await result.current.buscar(); });

    expect(client.abrir).toHaveBeenCalledWith('ABCDEF23');
    expect(onDocumento).toHaveBeenCalledWith('{"nome":"x"}');
  });

  it('mostra o erro e o limpa quando se digita', async () => {
    const { deps } = montar();
    const { result } = await renderHook(() => useBuscarPorCodigo(deps, vi.fn()));
    await act(async () => { await result.current.buscar(); });
    expect(result.current.erro).toBe('treinos.codigo.erros.formato');
    await act(async () => { result.current.onChangeCodigo('A'); });
    expect(result.current.erro).toBeNull();
  });

  it('link com conta busca sozinho, uma vez', async () => {
    const { deps, client, entrar } = montar();
    const onDocumento = vi.fn();
    const { result } = await renderHook(() => useBuscarPorCodigo(deps, onDocumento, 'ABCDEF23'));
    await flush();
    await entrar('c2');
    await flush();

    expect(result.current.codigo).toBe('ABCD-EF23');
    expect(client.abrir).toHaveBeenCalledTimes(1);
    expect(onDocumento).toHaveBeenCalledTimes(1);
  });

  it('link sem conta guarda o código e continua depois do acesso', async () => {
    const { deps, client, conta, entrar } = montar();
    conta.id = null;
    const { result } = await renderHook(() => useBuscarPorCodigo(deps, vi.fn(), 'ABCDEF23'));
    await flush();
    expect(result.current.conectado).toBe(false);
    expect(result.current.codigo).toBe('ABCD-EF23');
    expect(client.abrir).not.toHaveBeenCalled();

    await entrar('c1');
    await flush();
    expect(client.abrir).toHaveBeenCalledWith('ABCDEF23');
  });

  it('link malformado aparece no campo com a mensagem de formato', async () => {
    const { deps } = montar();
    const { result } = await renderHook(() => useBuscarPorCodigo(deps, vi.fn(), 'ABC'));
    await flush();
    expect(result.current.codigo).toBe('ABC');
    expect(result.current.erro).toBe('treinos.codigo.erros.formato');
  });
});

describe('revisão — geração e busca', () => {
  it('toque duplo gera um código só', async () => {
    const { deps, client } = montar();
    const { result } = await renderHook(() => useCompartilharPorCodigo('t1', deps.codigos));
    await flush();

    await act(async () => { await Promise.all([result.current.gerar(), result.current.gerar()]); });

    expect(client.gerar).toHaveBeenCalledTimes(1);
  });

  it('sem resposta na geração, recarrega a lista e mostra o código que foi criado', async () => {
    const { deps, client } = montar();
    const criado = { ...ativo('CCCCCCCC'), nome: 'Peito' };
    client.gerar.mockRejectedValue(new TypeError('Network request failed'));
    client.listar.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValue([criado]);
    const { result } = await renderHook(() => useCompartilharPorCodigo('t1', deps.codigos));
    await flush();

    await act(async () => { await result.current.gerar(); });

    expect(result.current.gerado?.codigo).toBe('CCCCCCCC');
    expect(result.current.erro).toBeNull();
    expect(result.current.ativos).toEqual([criado]);
  });

  it('sem resposta e sem código na lista, mostra o erro com a lista atualizada', async () => {
    const { deps, client } = montar();
    client.gerar.mockRejectedValue(new CodigosTreinoApiError(408));
    const { result } = await renderHook(() => useCompartilharPorCodigo('t1', deps.codigos));
    await flush();

    await act(async () => { await result.current.gerar(); });

    expect(result.current.erro).toBe('treinos.codigo.erros.sem_internet');
    expect(result.current.ativos).toHaveLength(2);
  });

  it('o código corrigido antes de entrar na conta é o que se busca', async () => {
    const { deps, client, conta, entrar } = montar();
    conta.id = null;
    const { result } = await renderHook(() => useBuscarPorCodigo(deps, vi.fn(), 'ABCDEF23'));
    await act(async () => { result.current.onChangeCodigo('WXYZ-WXYZ'); });

    await entrar('c1');
    await flush();

    expect(client.abrir.mock.calls).toEqual([['WXYZWXYZ']]);
  });
});
