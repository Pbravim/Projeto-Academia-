import { describe, expect, it, vi } from 'vitest';

import type { SessaoTreinoPrimitives } from '../../../domain/sessoes/entities/SessaoTreino';
import { act, renderHook } from '../../../test/renderHook';

import { type SessaoAtivaControllerDependencies, useSessaoAtivaController } from './useSessaoAtivaController';

vi.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'pt-BR' }] }));
vi.mock('expo-sqlite', () => ({}));

/** #292: depois de registrar, a sugestão é pedida de novo; sem o tipo, ela seria tratada como `reps_load`. */
const sessao = { id: 's1', status: 'em_andamento' } as SessaoTreinoPrimitives;

describe('segunda chamada de sugestão', () => {
  it.each(['reps_only', 'hold', 'reps_load'])('registrar uma série (%s), sozinha ou em lote, repete o tipo de registro', async (trackingTypeSnapshot) => {
    const executeLote = vi.fn().mockResolvedValue(new Map());
    const deps = {
      getSessaoDetalhe: {
        execute: vi.fn().mockResolvedValue({
          sessao,
          exercicios: [{
            sessaoExercicio: { id: 'se1', sessaoTreinoId: 's1', exercicioId: 'ex1', trackingTypeSnapshot, execucoesRecomendadas: 12, cargaPadrao: null },
            series: [],
          }],
        }),
      },
      registrarSerie: { execute: vi.fn().mockResolvedValue({ id: 'sr1', sessaoExercicioId: 'se1', ordem: 1 }) },
      sugerirProgressao: { executeLote },
      logger: { info: vi.fn(), error: vi.fn() },
    } as unknown as SessaoAtivaControllerDependencies;
    const { result } = await renderHook(() => useSessaoAtivaController(sessao, deps, () => undefined, () => undefined));

    await act(async () => { await result.current.onRegistrarSerie({ sessaoExercicioId: 'se1', repeticoes: 12, cargaKg: 1 }); });
    await act(async () => { await result.current.onRegistrarSeriesEmLote([{ sessaoExercicioId: 'se1', repeticoes: 12, cargaKg: 1 }]); });

    expect(executeLote).toHaveBeenCalledTimes(3);
    expect(executeLote.mock.calls.map(([inputs]) => inputs[0].trackingType)).toEqual([trackingTypeSnapshot, trackingTypeSnapshot, trackingTypeSnapshot]);
  });

  it('o lote grava uma série de cada vez, na ordem em que as cargas foram passadas', async () => {
    const passos: string[] = [];
    const deps = {
      getSessaoDetalhe: { execute: vi.fn().mockResolvedValue({ sessao, exercicios: [] }) },
      registrarSerie: {
        execute: vi.fn(async ({ cargaKg }: { cargaKg?: number }) => {
          passos.push(`início ${cargaKg}`);
          await Promise.resolve();
          passos.push(`fim ${cargaKg}`);
          return { id: `sr${cargaKg}`, sessaoExercicioId: 'se1' };
        }),
      },
      sugerirProgressao: { executeLote: vi.fn().mockResolvedValue(new Map()) },
      logger: { info: vi.fn(), error: vi.fn() },
    } as unknown as SessaoAtivaControllerDependencies;
    const { result } = await renderHook(() => useSessaoAtivaController(sessao, deps, () => undefined, () => undefined));

    await act(async () => {
      await result.current.onRegistrarSeriesEmLote([2, 5].map((cargaKg) => ({ sessaoExercicioId: 'se1', repeticoes: 12, cargaKg })));
    });

    expect(passos).toEqual(['início 2', 'fim 2', 'início 5', 'fim 5']);
  });

  /** Um exercício sem séries e um registro que recusa as cargas de `recusadas`. */
  const comRecusa = async (recusadas: Set<number>) => {
    const gravadas: number[] = [];
    const deps = {
      getSessaoDetalhe: {
        execute: vi.fn().mockResolvedValue({
          sessao, exercicios: [{ sessaoExercicio: { id: 'se1', sessaoTreinoId: 's1', exercicioId: 'ex1', trackingTypeSnapshot: 'reps_only', cargaPadrao: null }, series: [] }],
        }),
      },
      registrarSerie: {
        execute: vi.fn(async ({ cargaKg }: { cargaKg: number }) => {
          if (recusadas.has(cargaKg)) throw new Error('disco cheio');
          gravadas.push(cargaKg);
          return { id: `sr${cargaKg}`, sessaoExercicioId: 'se1', cargaKg };
        }),
      },
      sugerirProgressao: { executeLote: vi.fn().mockResolvedValue(new Map()) },
      logger: { info: vi.fn(), error: vi.fn() },
    } as unknown as SessaoAtivaControllerDependencies;
    const { result } = await renderHook(() => useSessaoAtivaController(sessao, deps, () => undefined, () => undefined));
    const lote = async (...cargas: number[]) => {
      let gravou: boolean | void;
      await act(async () => { gravou = await result.current.onRegistrarSeriesEmLote(cargas.map((cargaKg) => ({ sessaoExercicioId: 'se1', repeticoes: 12, cargaKg }))); });
      return gravou!;
    };
    return { result, lote, gravadas, naTela: () => result.current.detalhe!.exercicios[0].series.map((s) => s.cargaKg) };
  };

  it('as séries do lote aparecem na tela na ordem em que foram gravadas', async () => {
    const { lote, naTela } = await comRecusa(new Set());

    expect(await lote(5, 2, 3)).toBe(true);
    expect(naTela()).toEqual([5, 2, 3]);
  });

  it('falha na segunda de três: mostra a que entrou, avisa, e o resto pode ser gravado depois', async () => {
    const recusadas = new Set([2]);
    const { result, lote, naTela, gravadas } = await comRecusa(recusadas);

    expect(await lote(5, 2, 3)).toBe(false);
    expect(naTela()).toEqual([5]);
    expect(result.current.errorMessage).toBe('Não foi possível registrar as séries.');

    recusadas.clear();
    expect(await lote(2, 3)).toBe(true);
    expect(naTela()).toEqual([5, 2, 3]);
    expect(gravadas).toEqual([5, 2, 3]);
    expect(result.current.errorMessage).toBeNull();
  });
});
