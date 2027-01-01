import { afterEach, describe, expect, it, vi } from 'vitest';

import type { SessaoTreinoPrimitives } from '../../../domain/sessoes/entities/SessaoTreino';
import { act, renderHook } from '../../../test/renderHook';

import { DURACAO_AVISO_MS } from './useSeriesApagadas';
import { type SessaoAtivaControllerDependencies, useSessaoAtivaController } from './useSessaoAtivaController';

vi.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'pt-BR' }] }));
vi.mock('expo-sqlite', () => ({}));

const sessao = { id: 's1', treinoId: 't1' } as SessaoTreinoPrimitives;
const serie = (id: string, ordem: number) => ({
  id, sessaoExercicioId: 'se1', ordem, tipoSerie: 'valida', cargaKg: 50, repeticoes: 8,
  observacao: null, duracaoSegundos: null, distanciaMetros: null, intensidade: null,
});
const detalhe = () => ({
  sessao,
  exercicios: [{
    sessaoExercicio: { id: 'se1', exercicioId: 'ex1' },
    series: [serie('a', 1), serie('b', 2), serie('c', 3)],
  }],
});

async function montar(overrides: Record<string, unknown> = {}) {
  const exec = () => ({ execute: vi.fn().mockResolvedValue(undefined) });
  const deps = {
    getSessaoDetalhe: { execute: vi.fn().mockResolvedValue(detalhe()) },
    deleteSerie: exec(),
    restaurarSerie: exec(),
    substituirExercicio: exec(),
    sugerirSubstitutos: { execute: vi.fn().mockResolvedValue([]) },
    sugerirProgressao: { executeLote: vi.fn().mockResolvedValue(new Map()) },
    logger: { info: vi.fn(), error: vi.fn() },
    ...overrides,
  } as unknown as SessaoAtivaControllerDependencies;
  const hook = await renderHook(() => useSessaoAtivaController(sessao, deps, () => undefined, () => undefined));
  const ids = () => hook.result.current.detalhe!.exercicios[0].series.map((s) => s.id);
  return { ...hook, deps, ids };
}

describe('useSessaoAtivaController — desfazer exclusão de série (#167)', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('guarda a série apagada e a restaura na mesma posição', async () => {
    const { result, deps, ids } = await montar();
    await act(async () => { await result.current.onDeleteSerie('b'); });
    expect(ids()).toEqual(['a', 'c']);
    expect(result.current.exclusoesPendentes).toHaveLength(1);

    await act(async () => { await result.current.onDesfazerExclusao!(result.current.exclusoesPendentes![0].id); });

    expect(deps.restaurarSerie!.execute).toHaveBeenCalledWith(serie('b', 2));
    expect(ids()).toEqual(['a', 'b', 'c']);
    expect(result.current.exclusoesPendentes).toEqual([]);
  });

  it('o aviso expira depois de alguns segundos', async () => {
    const { result } = await montar();
    vi.useFakeTimers();
    await act(async () => { await result.current.onDeleteSeries(['a', 'b']); });
    expect(result.current.exclusoesPendentes![0].series.map((s) => s.id)).toEqual(['a', 'b']);

    await act(async () => { vi.advanceTimersByTime(DURACAO_AVISO_MS); });
    expect(result.current.exclusoesPendentes).toEqual([]);
  });

  it('não oferece desfazer quando a exclusão falha', async () => {
    const { result } = await montar({ deleteSerie: { execute: vi.fn().mockRejectedValue(new Error('x')) } });
    await act(async () => { await result.current.onDeleteSerie('b'); });
    expect(result.current.exclusoesPendentes).toEqual([]);
  });

  it('mantém o aviso, marcado como falho, quando a restauração falha', async () => {
    const { result, ids } = await montar({ restaurarSerie: { execute: vi.fn().mockRejectedValue(new Error('x')) } });
    await act(async () => { await result.current.onDeleteSerie('b'); });
    await act(async () => { await result.current.onDesfazerExclusao!(result.current.exclusoesPendentes![0].id); });
    expect(result.current.exclusoesPendentes![0].falhou).toBe(true);
    expect(ids()).toEqual(['a', 'c']);
  });

  it('descarta o desfazer quando o exercício é substituído', async () => {
    const { result } = await montar();
    await act(async () => { await result.current.onDeleteSerie('b'); });
    await act(async () => { await result.current.onAbrirSubstituicao('se1'); });
    await act(async () => { await result.current.onConfirmarSubstituicao('ex2', null); });
    expect(result.current.exclusoesPendentes).toEqual([]);
  });
});
