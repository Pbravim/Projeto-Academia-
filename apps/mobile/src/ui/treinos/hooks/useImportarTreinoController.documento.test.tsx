import { describe, expect, it, vi } from 'vitest';

import { ImportarTreinoUseCase } from '../../../application/treinos/use-cases/ImportarTreinoUseCase';
import { InMemoryExerciseRepository } from '../../../infrastructure/exercises/InMemoryExerciseRepository';
import { act, renderHook } from '../../../test/renderHook';

import { useImportarTreinoController,type UseImportarTreinoControllerDependencies } from './useImportarTreinoController';

vi.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'pt-BR' }] }));
vi.mock('expo-sqlite', () => ({}));

function montar() {
  const confirmar = vi.fn();
  const deps = {
    importarTreino: new ImportarTreinoUseCase({ exerciseRepository: new InMemoryExerciseRepository() }),
    confirmarImportacao: { execute: confirmar },
    listExercises: { execute: async () => [] },
    logger: { error: vi.fn() },
  } as unknown as UseImportarTreinoControllerDependencies;
  return { deps, confirmar };
}

describe('useImportarTreinoController — documento de um código', () => {
  it('vai para a revisão sem gravar nada', async () => {
    const { deps, confirmar } = montar();
    const { result } = await renderHook(() => useImportarTreinoController(deps, vi.fn()));
    const documento = JSON.stringify({ schema: 'projeto-academia/treino@1', nome: 'Peito', exercicios: [{ nome: 'Supino' }] });

    await act(async () => { await result.current.analisarDocumento(documento); });

    expect(result.current.etapa).toBe('revisao');
    expect(result.current.itens).toHaveLength(1);
    expect(confirmar).not.toHaveBeenCalled();
  });

  it('resposta que não é um treino é recusada como um texto colado', async () => {
    const { deps } = montar();
    const { result } = await renderHook(() => useImportarTreinoController(deps, vi.fn()));

    await act(async () => { await result.current.analisarDocumento('{"qualquer":1}'); });

    expect(result.current.etapa).toBe('entrada');
    expect(result.current.errorMessage).toBe('O JSON não indica o schema do treino.');
  });
});
