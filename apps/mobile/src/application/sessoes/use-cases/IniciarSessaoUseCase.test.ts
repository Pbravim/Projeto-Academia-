import { describe, expect, it } from 'vitest';

import { Exercise } from '../../../domain/exercises/entities/Exercise';
import { Treino } from '../../../domain/treinos/entities/Treino';
import { TreinoExercicio } from '../../../domain/treinos/entities/TreinoExercicio';
import { InMemoryExerciseRepository } from '../../../infrastructure/exercises/InMemoryExerciseRepository';
import { InMemorySessaoExercicioRepository } from '../../../infrastructure/sessoes/InMemorySessaoExercicioRepository';
import { InMemorySessaoTreinoRepository } from '../../../infrastructure/sessoes/InMemorySessaoTreinoRepository';
import { InMemoryTreinoExercicioRepository } from '../../../infrastructure/treinos/InMemoryTreinoExercicioRepository';
import { InMemoryTreinoRepository } from '../../../infrastructure/treinos/InMemoryTreinoRepository';
import { UpdateExerciseUseCase } from '../../exercises/use-cases/UpdateExerciseUseCase';
import { TreinoNotFoundError } from '../../treinos/errors/TreinoNotFoundError';
import { SessaoJaAtivaError } from '../errors/SessaoJaAtivaError';

import { FinalizarSessaoUseCase } from './FinalizarSessaoUseCase';
import { IniciarSessaoUseCase } from './IniciarSessaoUseCase';

function makeRepos() {
  return {
    sessaoTreinoRepository: new InMemorySessaoTreinoRepository(),
    sessaoExercicioRepository: new InMemorySessaoExercicioRepository(),
    treinoRepository: new InMemoryTreinoRepository(),
    treinoExercicioRepository: new InMemoryTreinoExercicioRepository(),
    exerciseRepository: new InMemoryExerciseRepository(),
  };
}

let counter = 0;
function makeUseCase(repos: ReturnType<typeof makeRepos>) {
  return new IniciarSessaoUseCase({
    ...repos,
    idGenerator: () => `id_${++counter}`,
    now: () => new Date('2026-05-02T10:00:00.000Z'),
  });
}

async function seedTreinoComExercicio(repos: ReturnType<typeof makeRepos>) {
  const treino = Treino.create({
    id: 'treino_1',
    name: 'Treino A',
    createdAt: new Date(),
  });
  await repos.treinoRepository.save(treino);

  const exercise = Exercise.create({
    id: 'exercise_1',
    name: 'Supino reto',
    groupMuscles: ['Peito'],
    category: 'Composto',
    createdAt: new Date(),
  });
  await repos.exerciseRepository.save(exercise);

  const te = TreinoExercicio.create({
    id: 'te_1',
    treinoId: 'treino_1',
    exercicioId: 'exercise_1',
    ordem: 1,
    seriesRecomendadas: null,
    execucoesRecomendadas: null,
    cargaPadrao: null,
    tempoDescansoSegundos: null,
    metodo: 'normal' as const,
    grupoId: null,
    duracaoRecomendadaSegundos: null,
    distanciaRecomendadaMetros: null,
    intensidadeRecomendada: null,
  });
  await repos.treinoExercicioRepository.save(te);
}

describe('IniciarSessaoUseCase', () => {
  it('permite finalizar a sessão iniciada e recusa novo início enquanto a ficha estiver arquivada', async () => {
    const repos = makeRepos();
    await seedTreinoComExercicio(repos);
    const iniciar = makeUseCase(repos);
    const sessao = await iniciar.execute('treino_1');
    const agora = new Date('2026-05-02T11:00:00.000Z');
    await repos.treinoRepository.setArquivado('treino_1', true, agora.toISOString());

    const finalizar = new FinalizarSessaoUseCase({ ...repos, now: () => agora });
    const finalizada = await finalizar.execute(sessao.id);
    expect(finalizada).toMatchObject({ status: 'finalizada', treinoNomeSnapshot: 'Treino A' });
    expect(await repos.sessaoExercicioRepository.listBySessaoId(sessao.id)).toHaveLength(1);
    await expect(iniciar.execute('treino_1')).rejects.toBeInstanceOf(TreinoNotFoundError);
    expect(await repos.sessaoTreinoRepository.findAtiva()).toBeNull();
  });

  it('creates a session with snapshots from the treino exercises', async () => {
    counter = 0;
    const repos = makeRepos();
    await seedTreinoComExercicio(repos);

    const sessao = await makeUseCase(repos).execute('treino_1');

    expect(sessao.treinoNomeSnapshot).toBe('Treino A');
    expect(sessao.status).toBe('em_andamento');
    expect(sessao.dataHoraFim).toBeNull();

    const exercicios = await repos.sessaoExercicioRepository.listBySessaoId(
      sessao.id,
    );
    expect(exercicios).toHaveLength(1);
    expect(exercicios[0].toPrimitives().nomeSnapshot).toBe('Supino reto');
    expect(exercicios[0].toPrimitives().realizado).toBe(false);
  });

  it('preserves tempo de descanso from the treino when starting a sessao', async () => {
    counter = 0;
    const repos = makeRepos();
    const treino = Treino.create({
      id: 'treino_1',
      name: 'Treino A',
      createdAt: new Date(),
    });
    await repos.treinoRepository.save(treino);

    const exercise = Exercise.create({
      id: 'exercise_1',
      name: 'Supino reto',
      groupMuscles: ['Peito'],
      category: 'Composto',
      createdAt: new Date(),
    });
    await repos.exerciseRepository.save(exercise);

    const te = TreinoExercicio.create({
      id: 'te_1',
      treinoId: 'treino_1',
      exercicioId: 'exercise_1',
      ordem: 1,
      seriesRecomendadas: null,
      execucoesRecomendadas: null,
      cargaPadrao: null,
      tempoDescansoSegundos: 90,
      metodo: 'normal' as const,
      grupoId: null,
      duracaoRecomendadaSegundos: null,
      distanciaRecomendadaMetros: null,
      intensidadeRecomendada: null,
    });
    await repos.treinoExercicioRepository.save(te);

    const sessao = await makeUseCase(repos).execute('treino_1');
    const exercicios = await repos.sessaoExercicioRepository.listBySessaoId(
      sessao.id,
    );

    expect(exercicios[0].toPrimitives().tempoDescansoSegundos).toBe(90);
  });

  it('throws SessaoJaAtivaError when a session is already active', async () => {
    counter = 0;
    const repos = makeRepos();
    await seedTreinoComExercicio(repos);

    const useCase = makeUseCase(repos);
    await useCase.execute('treino_1');

    await expect(useCase.execute('treino_1')).rejects.toThrow(
      SessaoJaAtivaError,
    );
  });

  it('throws TreinoNotFoundError when treino does not exist', async () => {
    counter = 0;
    const repos = makeRepos();

    await expect(makeUseCase(repos).execute('non_existent')).rejects.toThrow(
      TreinoNotFoundError,
    );
  });

  it('preserva snapshot mesmo apos edicao posterior do exercicio', async () => {
    counter = 0;
    const repos = makeRepos();
    await seedTreinoComExercicio(repos);

    const sessao = await makeUseCase(repos).execute('treino_1');

    // Simula edicao futura do exercicio no catalogo
    await new UpdateExerciseUseCase({
      exerciseRepository: repos.exerciseRepository,
      now: () => new Date(),
    }).execute({
      id: 'exercise_1',
      name: 'Supino inclinado',
      groupMuscles: ['Peito Superior'],
      category: 'Composto',
    });

    // O snapshot da sessao ja criada nao deve mudar
    const exercicios = await repos.sessaoExercicioRepository.listBySessaoId(
      sessao.id,
    );
    expect(exercicios[0].toPrimitives().nomeSnapshot).toBe('Supino reto');
    expect(exercicios[0].toPrimitives().grupoMuscularSnapshot).toBe('Peito');
  });
});
