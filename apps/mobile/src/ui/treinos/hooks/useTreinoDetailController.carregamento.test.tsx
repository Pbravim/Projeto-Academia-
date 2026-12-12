import { describe, expect, it, vi } from 'vitest';

import type { TreinoPrimitives } from '../../../domain/treinos/entities/Treino';
import type { TreinoExercicioPrimitives } from '../../../domain/treinos/entities/TreinoExercicio';
import { act,renderHook } from '../../../test/renderHook';

import { type TreinoDetailControllerDependencies,useTreinoDetailController } from './useTreinoDetailController';

// O módulo de i18n puxa expo-localization e o database client do SQLite
vi.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'pt-BR' }] }));
vi.mock('expo-sqlite', () => ({}));
const treino: TreinoPrimitives = {
  id: 't1',
  name: 'Peito',
  objetivo: null,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const te = (id: string, ordem: number): TreinoExercicioPrimitives => ({
  id,
  treinoId: 't1',
  exercicioId: `ex-${id}`,
  ordem,
  seriesRecomendadas: null,
  execucoesRecomendadas: null,
  cargaPadrao: null,
  tempoDescansoSegundos: null,
  metodo: 'normal',
  grupoId: null,
  duracaoRecomendadaSegundos: null,
  distanciaRecomendadaMetros: null,
  intensidadeRecomendada: null,
});

type Deps = TreinoDetailControllerDependencies;

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const createDeps = (overrides: Partial<Deps> = {}): Deps => ({
  listTreinoExercicios: { execute: vi.fn().mockResolvedValue([te('a', 1), te('b', 2), te('c', 3)]) } as never,
  addExercicioAoTreino: { execute: vi.fn() } as never,
  removeExercicioDoTreino: { execute: vi.fn() } as never,
  reordenarExercicios: { execute: vi.fn().mockResolvedValue(undefined) } as never,
  updateTreino: { execute: vi.fn() } as never,
  listExercises: { execute: vi.fn().mockResolvedValue([]) } as never,
  updateRecomendacoes: vi.fn(),
  updateMetodoGrupo: vi.fn(),
  listAlternativas: vi.fn().mockResolvedValue([]),
  addAlternativa: vi.fn(),
  removeAlternativa: vi.fn(),
  getSessaoAtiva: vi.fn().mockResolvedValue(null),
  cancelarSessao: vi.fn(),
  exportarTreino: { execute: vi.fn() } as never,
  compartilharArquivo: vi.fn(),
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() } as never,
  ...overrides,
});

const flush = async () => {
  for (let i = 0; i < 4; i++) {
    await act(async () => { await Promise.resolve(); });
  }
};

const ordemDe = (lista: TreinoExercicioPrimitives[]) =>
  [...lista].sort((x, y) => x.ordem - y.ordem).map((x) => x.id);

// #115: o detalhe sinaliza o carregamento e mostra os exercícios antes das alternativas.
describe('useTreinoDetailController — carregamento progressivo (#115)', () => {
  it('fica carregando até a ficha chegar e não espera as alternativas', async () => {
    const alternativas = deferred<never[]>();
    const deps = createDeps({ listAlternativas: vi.fn(() => alternativas.promise) });
    const { result } = await renderHook(() => useTreinoDetailController(treino, deps, vi.fn(), vi.fn()));

    await flush();

    expect(result.current.isLoading).toBe(false);
    expect(ordemDe(result.current.treinoExercicios)).toEqual(['a', 'b', 'c']);
    expect(result.current.alternativasByExercicioId.size).toBe(0);

    await act(async () => { alternativas.resolve([]); });
    await flush();
    expect(result.current.alternativasByExercicioId.size).toBe(3);
  });

  it('começa carregando e só termina depois que a ficha responde', async () => {
    const ficha = deferred<TreinoExercicioPrimitives[]>();
    const deps = createDeps({ listTreinoExercicios: { execute: vi.fn(() => ficha.promise) } as never });
    const { result } = await renderHook(() => useTreinoDetailController(treino, deps, vi.fn(), vi.fn()));
    await flush();
    expect(result.current.isLoading).toBe(true);

    await act(async () => { ficha.resolve([]); });
    await flush();
    expect(result.current.isLoading).toBe(false);
    expect(result.current.treinoExercicios).toEqual([]);
  });

  it('termina o carregamento e mostra o erro quando a ficha falha', async () => {
    const deps = createDeps({ listTreinoExercicios: { execute: vi.fn().mockRejectedValue(new Error('x')) } as never });
    const { result } = await renderHook(() => useTreinoDetailController(treino, deps, vi.fn(), vi.fn()));
    await flush();
    expect(result.current.isLoading).toBe(false);
    expect(result.current.errorMessage).not.toBeNull();
  });
});

// #118: a nova ordem aparece antes da gravação terminar e sem recarregar o catálogo.
describe('useTreinoDetailController — reordenação imediata (#118)', () => {
  it('aplica a nova ordem na hora e não recarrega catálogo nem alternativas', async () => {
    const gravacao = deferred<void>();
    const deps = createDeps({ reordenarExercicios: { execute: vi.fn(() => gravacao.promise) } as never });
    const { result } = await renderHook(() => useTreinoDetailController(treino, deps, vi.fn(), vi.fn()));
    await flush();
    const catalogo = vi.mocked(deps.listExercises.execute).mock.calls.length;
    const alternativas = vi.mocked(deps.listAlternativas).mock.calls.length;

    let p!: Promise<void>;
    await act(async () => { p = result.current.onMoveDown('a'); await Promise.resolve(); });
    expect(ordemDe(result.current.treinoExercicios)).toEqual(['b', 'a', 'c']);
    expect(result.current.isReordering).toBe(true);

    await act(async () => { gravacao.resolve(); await p; });
    await flush();
    expect(ordemDe(result.current.treinoExercicios)).toEqual(['b', 'a', 'c']);
    expect(result.current.isReordering).toBe(false);
    expect(deps.reordenarExercicios.execute).toHaveBeenCalledWith({ treinoId: 't1', treinoExercicioIds: ['b', 'a', 'c'] });
    expect(vi.mocked(deps.listExercises.execute).mock.calls.length).toBe(catalogo);
    expect(vi.mocked(deps.listAlternativas).mock.calls.length).toBe(alternativas);
  });

  it('movimentos consecutivos acumulam sobre a ordem nova', async () => {
    const deps = createDeps();
    const { result } = await renderHook(() => useTreinoDetailController(treino, deps, vi.fn(), vi.fn()));
    await flush();
    await act(async () => { await result.current.onMoveDown('a'); });
    await act(async () => { await result.current.onMoveDown('a'); });
    expect(ordemDe(result.current.treinoExercicios)).toEqual(['b', 'c', 'a']);
    expect(deps.reordenarExercicios.execute).toHaveBeenLastCalledWith({ treinoId: 't1', treinoExercicioIds: ['b', 'c', 'a'] });
  });

  it('se a gravação falha, volta à ordem salva e avisa', async () => {
    const deps = createDeps({ reordenarExercicios: { execute: vi.fn().mockRejectedValue(new Error('db')) } as never });
    const { result } = await renderHook(() => useTreinoDetailController(treino, deps, vi.fn(), vi.fn()));
    await flush();
    await act(async () => { await result.current.onMoveDown('a'); });
    await flush();
    expect(ordemDe(result.current.treinoExercicios)).toEqual(['a', 'b', 'c']);
    expect(result.current.errorMessage).not.toBeNull();
  });
});
