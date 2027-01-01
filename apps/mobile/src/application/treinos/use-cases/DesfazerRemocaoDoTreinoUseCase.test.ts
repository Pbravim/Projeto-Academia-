import { beforeEach, describe, expect, it } from 'vitest';

import { Exercise } from '../../../domain/exercises/entities/Exercise';
import { Treino } from '../../../domain/treinos/entities/Treino';
import { TreinoExercicio, type TreinoExercicioPrimitives } from '../../../domain/treinos/entities/TreinoExercicio';
import { SQLiteExerciseRepository } from '../../../infrastructure/exercises/SQLiteExerciseRepository';
import { SQLiteTreinoExercicioRepository } from '../../../infrastructure/treinos/SQLiteTreinoExercicioRepository';
import { SQLiteTreinoRepository } from '../../../infrastructure/treinos/SQLiteTreinoRepository';
import { createTestDatabase } from '../../../test/db-setup';

import { DesfazerRemocaoDoTreinoUseCase } from './DesfazerRemocaoDoTreinoUseCase';
import { RemoveExercicioDoTreinoUseCase } from './RemoveExercicioDoTreinoUseCase';

const T = '2026-07-01T10:00:00.000Z';
const item = (n: number, over: Partial<TreinoExercicioPrimitives> = {}): TreinoExercicioPrimitives => ({
  id: `te-${n}`, treinoId: 'tr', exercicioId: `ex-${n}`, ordem: n, seriesRecomendadas: 4, execucoesRecomendadas: 8, cargaPadrao: 62.5,
  tempoDescansoSegundos: 90, metodo: 'drop_set', grupoId: null, duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null,
  intensidadeRecomendada: null, execucoesMaximas: 12, rirAlvo: 2, ...over,
});

let repositorio: SQLiteTreinoExercicioRepository;
let remover: RemoveExercicioDoTreinoUseCase;
let desfazer: DesfazerRemocaoDoTreinoUseCase;
const atuais = async () => (await repositorio.listByTreinoId('tr')).map((te) => te.toPrimitives());
const ids = async () => (await atuais()).map(({ id }) => id);

async function montar(itens: TreinoExercicioPrimitives[]) {
  for (const te of itens) await repositorio.save(TreinoExercicio.restore(te));
  return atuais();
}

beforeEach(async () => {
  const db = createTestDatabase();
  await new SQLiteTreinoRepository(db).save(Treino.restore({ id: 'tr', name: 'A', objetivo: null, createdAt: T, updatedAt: T }));
  for (const n of [1, 2, 3, 4]) {
    await new SQLiteExerciseRepository(db).save(Exercise.restore({
      id: `ex-${n}`, name: `Ex ${n}`, normalizedName: `ex ${n}`, groupMuscles: ['Peito'], category: 'Composto', equipment: null, loadUnit: 'kg',
      isCustom: true, createdAt: T, updatedAt: T, mediaOnline: null, mediaLocal: null, musculoAlvo: [], movementPattern: null, stabilizers: [],
      executionType: null, nameVariations: [], primaryEquipment: null, secondaryEquipment: null, catalogVersion: 0, trackingType: 'reps_load',
    }));
  }
  repositorio = new SQLiteTreinoExercicioRepository(db);
  remover = new RemoveExercicioDoTreinoUseCase({ treinoExercicioRepository: repositorio });
  desfazer = new DesfazerRemocaoDoTreinoUseCase({ treinoExercicioRepository: repositorio, database: db });
});

describe('DesfazerRemocaoDoTreinoUseCase', () => {
  it('devolve o exercício do meio ao mesmo lugar, com séries, faixa, carga, descanso e técnica', async () => {
    const antes = await montar([item(1), item(2), item(3)]);
    await remover.execute('te-2');
    expect(await ids()).toEqual(['te-1', 'te-3']);

    await desfazer.execute({ removidoId: 'te-2', antes });
    expect(await atuais()).toEqual(antes);
  });

  it('num bi-set, refaz o grupo que a remoção desfez', async () => {
    const antes = await montar([item(1, { grupoId: 'g' }), item(2, { grupoId: 'g' }), item(3)]);
    await repositorio.updateMetodoGrupo('te-1', 'drop_set', null); // o que a tela faz ao remover um de um par
    await remover.execute('te-2');

    await desfazer.execute({ removidoId: 'te-2', antes });
    expect((await atuais()).map(({ grupoId }) => grupoId)).toEqual(['g', 'g', null]);
  });

  it('não puxa de volta ao grupo quem saiu dele por escolha', async () => {
    const antes = await montar([item(1, { grupoId: 'g' }), item(2, { grupoId: 'g' }), item(3, { grupoId: 'g' })]);
    await remover.execute('te-2');
    await repositorio.updateMetodoGrupo('te-3', 'normal', null);

    await desfazer.execute({ removidoId: 'te-2', antes });
    expect((await atuais()).map(({ grupoId }) => grupoId)).toEqual(['g', 'g', null]);
  });

  it('mantém o que mudou depois da remoção: a ordem nova e o exercício acrescentado', async () => {
    const antes = await montar([item(1), item(2), item(3)]);
    await remover.execute('te-2');
    await repositorio.updateOrdem('te-3', 1);
    await repositorio.updateOrdem('te-1', 2);
    await repositorio.save(TreinoExercicio.restore(item(4, { ordem: 3 })));

    await desfazer.execute({ removidoId: 'te-2', antes });
    expect(await ids()).toEqual(['te-3', 'te-2', 'te-1', 'te-4']);
  });

  it('se a pessoa já o adicionou de novo, não mexe em nada', async () => {
    const antes = await montar([item(1), item(2)]);
    await remover.execute('te-2');
    await repositorio.save(TreinoExercicio.restore(item(2, { seriesRecomendadas: 1 })));

    await desfazer.execute({ removidoId: 'te-2', antes });
    expect((await atuais())[1]).toMatchObject({ id: 'te-2', seriesRecomendadas: 1 });
  });

  it('se o par do bi-set já entrou em outro grupo, ele volta solto, não num grupo só dele', async () => {
    const antes = await montar([item(1, { grupoId: 'g' }), item(2, { grupoId: 'g' }), item(3)]);
    await repositorio.updateMetodoGrupo('te-1', 'drop_set', null);
    await remover.execute('te-2');
    await repositorio.updateMetodoGrupo('te-1', 'drop_set', 'h');
    await repositorio.updateMetodoGrupo('te-3', 'drop_set', 'h');

    await desfazer.execute({ removidoId: 'te-2', antes });
    const depois = await atuais();
    expect(Object.fromEntries(depois.map(({ id, grupoId }) => [id, grupoId]))).toEqual({ 'te-1': 'h', 'te-2': null, 'te-3': 'h' });
    expect(depois.find(({ id }) => id === 'te-2')?.metodo).toBe('drop_set');
  });

  it('se outro saiu do treino junto, a posição conta só quem ainda está nele', async () => {
    const antes = await montar([item(1), item(2), item(3), item(4)]);
    await remover.execute('te-1');
    await remover.execute('te-3');

    await desfazer.execute({ removidoId: 'te-3', antes }); // a lista ainda trazia o primeiro removido
    expect(await ids()).toEqual(['te-2', 'te-3', 'te-4']);
  });
});
