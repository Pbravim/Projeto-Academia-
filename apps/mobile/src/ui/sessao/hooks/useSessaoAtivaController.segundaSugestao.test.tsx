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
});
