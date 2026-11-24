import { describe, expect, it, vi } from 'vitest';

import { ListTreinosUseCase } from '../../../application/treinos/use-cases/ListTreinosUseCase';
import { SetTreinoArquivadoUseCase } from '../../../application/treinos/use-cases/SetTreinoArquivadoUseCase';
import { Treino, type TreinoPrimitives } from '../../../domain/treinos/entities/Treino';
import { TreinoValidationError } from '../../../domain/treinos/errors/TreinoValidationError';
import { InMemoryTreinoRepository } from '../../../infrastructure/treinos/InMemoryTreinoRepository';
import { act,renderHook } from '../../../test/renderHook';

import { type TreinoListControllerDependencies,useTreinoListController } from './useTreinoListController';

// The i18n module pulls expo-localization and the SQLite database client
vi.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'pt-BR' }] }));
vi.mock('expo-sqlite', () => ({}));

const treinoA: TreinoPrimitives = {
  id: 't1',
  name: 'Peito',
  objetivo: 'Hipertrofia',
  createdAt: '2024-01-01T00:00:00Z',
  updatedAt: '2024-01-01T00:00:00Z',
};

const createMockDependencies = (overrides?: Partial<TreinoListControllerDependencies>): TreinoListControllerDependencies => ({
  createTreino: {
    execute: vi.fn().mockResolvedValue(treinoA),
  } as never,
  listTreinos: {
    execute: vi.fn().mockResolvedValue([treinoA]),
  } as never,
  setTreinoArquivado: {
    execute: vi.fn().mockResolvedValue(undefined),
  } as never,
  onTreinosSincronizados: () => vi.fn(),
  deleteTreino: {
    execute: vi.fn().mockResolvedValue(undefined),
  } as never,
  duplicarTreino: {
    execute: vi.fn().mockResolvedValue(treinoA),
  } as never,
  countExerciciosByTreino: vi.fn().mockResolvedValue({ t1: 5 }),
  logger: {
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
  } as never,
  ...overrides,
});

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
  });
  await act(async () => {
    await Promise.resolve();
  });
  await act(async () => {
    await Promise.resolve();
  });
};

describe('useTreinoListController', () => {
  it('atualiza a lista quando chega um arquivamento remoto', async () => {
    let notificar: (() => void) | undefined;
    const dependencies = createMockDependencies({
      listTreinos: { execute: vi.fn().mockResolvedValueOnce([treinoA]).mockResolvedValue([{ ...treinoA, arquivado: true }]) } as never,
      onTreinosSincronizados: (listener) => {
        notificar = listener;
        return vi.fn();
      },
    });
    const { result } = await renderHook(() => useTreinoListController(dependencies, vi.fn()));
    await flush();
    expect(result.current.treinos[0].arquivado).toBeUndefined();

    await act(async () => { notificar?.(); });
    expect(result.current.treinos[0].arquivado).toBe(true);
  });

  it('recarrega a lista após arquivar e restaurar pela aplicação', async () => {
    const repository = new InMemoryTreinoRepository();
    await repository.save(Treino.restore(treinoA));
    const dependencies = createMockDependencies({
      listTreinos: new ListTreinosUseCase(repository),
      setTreinoArquivado: new SetTreinoArquivadoUseCase(repository, () => new Date('2026-11-24T09:00:00Z')),
    });
    const { result } = await renderHook(() => useTreinoListController(dependencies, vi.fn()));
    await flush();

    await act(async () => { await result.current.onSetArquivado(treinoA.id, true); });
    expect(result.current.treinos[0].arquivado).toBe(true);
    expect(result.current.feedbackArquivo?.erro).toBe(false);

    await act(async () => { await result.current.onSetArquivado(treinoA.id, false); });
    expect(result.current.treinos[0].arquivado).toBeFalsy();
  });

  it('mostra erro de arquivamento junto à lista após falha na gravação', async () => {
    const execute = vi.fn().mockRejectedValue(new Error('falha ao persistir'));
    const dependencies = createMockDependencies({ setTreinoArquivado: { execute } as never });
    const { result } = await renderHook(() => useTreinoListController(dependencies, vi.fn()));
    await flush();

    await act(async () => { await result.current.onSetArquivado(treinoA.id, true); });
    expect(execute).toHaveBeenCalledWith(treinoA.id, true);
    expect(result.current.feedbackArquivo?.erro).toBe(true);
    expect(result.current.arquivandoId).toBeNull();
  });

  it('loads treinos on mount', async () => {
    const dependencies = createMockDependencies();
    const onSelectTreino = vi.fn();

    const { result } = await renderHook(() =>
      useTreinoListController(dependencies, onSelectTreino)
    );

    await flush();

    expect(result.current.treinos).toEqual([treinoA]);
    expect(result.current.isLoading).toBe(false);
    expect(dependencies.listTreinos.execute).toHaveBeenCalledTimes(1);
  });

  it('treinosVazios marks treinos with count 0', async () => {
    const dependencies = createMockDependencies({
      countExerciciosByTreino: vi.fn().mockResolvedValue({ t1: 0 }),
    });
    const onSelectTreino = vi.fn();

    const { result } = await renderHook(() =>
      useTreinoListController(dependencies, onSelectTreino)
    );

    await flush();

    expect(result.current.treinosVazios.has('t1')).toBe(true);
  });

  it('onSubmit with empty name shows validation error', async () => {
    const mockCreateTreino = {
      execute: vi.fn().mockRejectedValue(new TreinoValidationError('Nome obrigatorio')),
    } as never;
    const dependencies = createMockDependencies({
      createTreino: mockCreateTreino,
    });
    const onSelectTreino = vi.fn();

    const { result } = await renderHook(() =>
      useTreinoListController(dependencies, onSelectTreino)
    );

    await flush();

    await act(async () => {
      result.current.onChangeField('name', '');
    });

    await act(async () => {
      await result.current.onSubmit();
    });

    expect(result.current.errorMessage).toBe('Nome obrigatorio');
  });

  it('onSubmit success clears draft and reloads', async () => {
    const dependencies = createMockDependencies();
    const onSelectTreino = vi.fn();

    const { result } = await renderHook(() =>
      useTreinoListController(dependencies, onSelectTreino)
    );

    await flush();

    await act(async () => {
      result.current.onChangeField('name', 'Novo');
    });

    await act(async () => {
      await result.current.onSubmit();
    });

    expect(dependencies.createTreino.execute).toHaveBeenCalledWith({
      name: 'Novo',
      objetivo: undefined,
    });
    expect(dependencies.listTreinos.execute).toHaveBeenCalledTimes(2);
    expect(result.current.draft.name).toBe('');
    expect(onSelectTreino).toHaveBeenCalledWith(treinoA);
  });

  it('onDelete calls deleteTreino and reloads', async () => {
    const dependencies = createMockDependencies();
    const onSelectTreino = vi.fn();

    const { result } = await renderHook(() =>
      useTreinoListController(dependencies, onSelectTreino)
    );

    await flush();

    await act(async () => {
      await result.current.onDelete('t1');
    });

    expect(dependencies.deleteTreino.execute).toHaveBeenCalledWith('t1');
    expect(dependencies.listTreinos.execute).toHaveBeenCalledTimes(2);
  });

  it('onDuplicate calls duplicarTreino and reloads', async () => {
    const dependencies = createMockDependencies();
    const onSelectTreino = vi.fn();

    const { result } = await renderHook(() =>
      useTreinoListController(dependencies, onSelectTreino)
    );

    await flush();

    await act(async () => {
      await result.current.onDuplicate('t1');
    });

    expect(dependencies.duplicarTreino.execute).toHaveBeenCalledWith('t1');
    expect(dependencies.listTreinos.execute).toHaveBeenCalledTimes(2);
    expect(onSelectTreino).toHaveBeenCalledWith(treinoA);
  });

  it('onDelete sets deletingId during async op', async () => {
    let resolveDelete: () => void = () => {};
    const deletePromise = new Promise<void>((resolve) => {
      resolveDelete = resolve;
    });
    const mockDeleteTreino = {
      execute: vi.fn().mockReturnValue(deletePromise),
    } as never;
    const dependencies = createMockDependencies({
      deleteTreino: mockDeleteTreino,
    });
    const onSelectTreino = vi.fn();

    const { result } = await renderHook(() =>
      useTreinoListController(dependencies, onSelectTreino)
    );

    await flush();

    await act(async () => {
      result.current.onDelete('t1');
    });

    expect(result.current.deletingId).toBe('t1');

    // Clean up by resolving the promise
    await act(async () => {
      resolveDelete();
      await Promise.resolve();
    });
  });
});
