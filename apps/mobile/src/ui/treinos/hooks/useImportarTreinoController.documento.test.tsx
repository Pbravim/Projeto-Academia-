import { describe, expect, it, vi } from 'vitest';

import { ConfirmarImportacaoTreinoUseCase } from '../../../application/treinos/use-cases/ConfirmarImportacaoTreinoUseCase';
import { CreateTreinoUseCase } from '../../../application/treinos/use-cases/CreateTreinoUseCase';
import { ImportarTreinoUseCase } from '../../../application/treinos/use-cases/ImportarTreinoUseCase';
import { ListTreinosUseCase } from '../../../application/treinos/use-cases/ListTreinosUseCase';
import { Exercise } from '../../../domain/exercises/entities/Exercise';
import { Treino } from '../../../domain/treinos/entities/Treino';
import { InMemoryExerciseRepository } from '../../../infrastructure/exercises/InMemoryExerciseRepository';
import { InMemoryTreinoExercicioRepository } from '../../../infrastructure/treinos/InMemoryTreinoExercicioRepository';
import { InMemoryTreinoRepository } from '../../../infrastructure/treinos/InMemoryTreinoRepository';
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

const documento = (nome: string) =>
  JSON.stringify({ schema: 'projeto-academia/treino@1', nome, exercicios: [{ nome: 'Supino' }] });

describe('useImportarTreinoController — nome e respostas atrasadas', () => {
  it('nome repetido vindo de um código já chega com um livre, que se pode trocar e salvar', async () => {
    const exerciseRepository = new InMemoryExerciseRepository();
    await exerciseRepository.save(Exercise.create({ id: 'ex1', name: 'Supino', groupMuscles: ['Peito'], createdAt: new Date() }));
    const treinoRepository = new InMemoryTreinoRepository();
    await treinoRepository.save(Treino.create({ id: 't1', name: 'Treino A', createdAt: new Date() }));
    let id = 0;
    const idGenerator = () => `id-${++id}`;
    const deps = {
      importarTreino: new ImportarTreinoUseCase({ exerciseRepository }),
      confirmarImportacao: new ConfirmarImportacaoTreinoUseCase({
        createTreino: new CreateTreinoUseCase({ treinoRepository, idGenerator, now: () => new Date() }),
        treinoExercicioRepository: new InMemoryTreinoExercicioRepository(),
        idGenerator,
        gerarGrupoId: idGenerator,
      }),
      listTreinos: new ListTreinosUseCase(treinoRepository),
      listExercises: { execute: async () => [] },
      logger: { error: vi.fn() },
    } as unknown as UseImportarTreinoControllerDependencies;
    const onImportado = vi.fn();
    const { result } = await renderHook(() => useImportarTreinoController(deps, onImportado));

    await act(async () => { await result.current.analisarDocumento(documento('Treino A')); });
    expect(result.current.nome).toBe('Treino A (2)');

    await act(async () => { result.current.onChangeNome('Treino A'); });
    await act(async () => { await result.current.salvar(); });
    expect(result.current.errorMessage).toContain('Ja existe um treino');

    await act(async () => { result.current.onChangeNome('Do amigo'); });
    expect(result.current.errorMessage).toBeNull();
    await act(async () => { await result.current.salvar(); });
    expect(onImportado).toHaveBeenCalledWith(expect.objectContaining({ name: 'Do amigo' }));
  });

  it('a resposta de um código não substitui a revisão já aberta por texto colado', async () => {
    const { deps } = montar();
    const { result } = await renderHook(() => useImportarTreinoController(deps, vi.fn()));
    const buscaAtrasada = result.current.analisarDocumento;

    await act(async () => { result.current.onChangeTexto(documento('Colado')); });
    await act(async () => { await result.current.analisar(); });
    await act(async () => { await buscaAtrasada(documento('Do codigo')); });

    expect(result.current.nome).toBe('Colado');
    expect(result.current.texto).toContain('Colado');
  });
});
