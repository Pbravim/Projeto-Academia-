import { describe, expect, it, vi } from 'vitest';

import type { SessaoTreinoPrimitives } from '../../../domain/sessoes/entities/SessaoTreino';
import { act, renderHook } from '../../../test/renderHook';

import { type SessaoAtivaControllerDependencies, useSessaoAtivaController } from './useSessaoAtivaController';

vi.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'pt-BR' }] }));
vi.mock('expo-sqlite', () => ({}));

const sessao = { id: 's1', treinoId: null, treinoNomeSnapshot: 'Treino livre' } as unknown as SessaoTreinoPrimitives;
const exercicio = { id: 'e1', name: 'Supino', groupMuscles: ['Peito'] };

function deps(listExercises: () => Promise<unknown>, logger = { error: vi.fn() }) {
  const execute = vi.fn().mockResolvedValue(null);
  const generico = { execute, executeLote: vi.fn().mockResolvedValue({}) };
  const especificos: Record<string, unknown> = { listExercises: { execute: vi.fn(listExercises) }, logger };
  return new Proxy(especificos, {
    get: (alvo, chave: string) => (chave in alvo ? alvo[chave] : generico),
  }) as unknown as SessaoAtivaControllerDependencies;
}

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

describe('useSessaoAtivaController — carga do catálogo ao abrir "adicionar exercício"', () => {
  it('sinaliza carregando até o catálogo chegar', async () => {
    let entregar!: (lista: unknown[]) => void;
    const dependencias = deps(() => new Promise((resolve) => { entregar = resolve; }));
    const { result } = await renderHook(() => useSessaoAtivaController(sessao, dependencias, () => undefined, () => undefined));
    await flush();
    expect(result.current.exerciciosCarregando).toBe(false);

    await act(async () => { result.current.onToggleShowAddExercise(); });
    expect(result.current.exerciciosCarregando).toBe(true);
    expect(result.current.availableExercises).toEqual([]);

    await act(async () => { entregar([exercicio]); });
    await flush();
    expect(result.current.exerciciosCarregando).toBe(false);
    expect(result.current.availableExercises).toEqual([exercicio]);
  });

  it('se a carga falha, registra o erro e tenta de novo na próxima abertura', async () => {
    const logger = { error: vi.fn() };
    let chamadas = 0;
    const dependencias = deps(() => {
      chamadas += 1;
      return chamadas === 1 ? Promise.reject(new Error('falhou')) : Promise.resolve([exercicio]);
    }, logger);
    const { result } = await renderHook(() => useSessaoAtivaController(sessao, dependencias, () => undefined, () => undefined));
    await flush();

    await act(async () => { result.current.onToggleShowAddExercise(); });
    await flush();
    expect(logger.error).toHaveBeenCalledWith('sessao_ativa.load_exercicios_failed', expect.any(Error));
    expect(result.current.exerciciosCarregando).toBe(false);

    await act(async () => { result.current.onToggleShowAddExercise(); }); // fecha
    await act(async () => { result.current.onToggleShowAddExercise(); }); // reabre
    await flush();
    expect(chamadas).toBe(2);
    expect(result.current.availableExercises).toEqual([exercicio]);
  });
});
