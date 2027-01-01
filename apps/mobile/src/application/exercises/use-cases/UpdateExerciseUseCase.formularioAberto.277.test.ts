import { beforeEach, describe, expect, it } from 'vitest';

import { Exercise, type ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';
import { InMemoryExerciseRepository } from '../../../infrastructure/exercises/InMemoryExerciseRepository';

import { type UpdateExerciseInput, UpdateExerciseUseCase } from './UpdateExerciseUseCase';

/** #277: a carga do catálogo termina com o formulário aberto; o que ele mostra já não é o que está gravado. */

const aberto: ExercisePrimitives = {
  id: 'cat', name: 'Leg Curl', normalizedName: 'leg curl', groupMuscles: ['Posterior'], category: 'Isolado', equipment: 'Maquina',
  loadUnit: 'kg', isCustom: false, createdAt: 'x', updatedAt: 'x', mediaOnline: null, mediaLocal: null, musculoAlvo: [],
  movementPattern: null, stabilizers: [], executionType: null, nameVariations: [], primaryEquipment: null, secondaryEquipment: null,
  catalogVersion: 1, trackingType: 'reps_load',
};
const gravado: ExercisePrimitives = {
  ...aberto, name: 'Mesa Flexora', normalizedName: 'mesa flexora', groupMuscles: ['Posterior', 'Panturrilha'], catalogVersion: 2, mediaLocal: 'catalogo.gif',
};
/** O formulário envia todos os campos, mexidos ou não. */
const formulario = (mudancas: Partial<UpdateExerciseInput>): UpdateExerciseInput => ({
  id: 'cat', name: 'Leg Curl', groupMuscles: ['Posterior'], category: 'Isolado', equipment: 'Maquina', mediaOnline: undefined, mediaLocal: undefined,
  musculoAlvo: undefined, movementPattern: undefined, executionType: undefined, primaryEquipment: undefined, secondaryEquipment: undefined,
  aberto, ...mudancas,
});

let repo: InMemoryExerciseRepository;
const salvar = (mudancas: Partial<UpdateExerciseInput>) =>
  new UpdateExerciseUseCase({ exerciseRepository: repo, now: () => new Date('2027-01-01') }).execute(formulario(mudancas));

beforeEach(async () => {
  repo = new InMemoryExerciseRepository();
  await repo.save(Exercise.restore(gravado));
});

describe('salvar um formulário aberto antes de a carga terminar', () => {
  it('só a mídia: não liga a marca nem devolve os textos antigos', async () => {
    expect(await salvar({ mediaLocal: 'file:///meu.mp4' })).toEqual({
      ...gravado, mediaLocal: 'file:///meu.mp4', updatedAt: '2027-01-01T00:00:00.000Z',
    });
    expect(await repo.foiEditadoPeloUsuario('cat')).toBe(false);
  });

  it.each([null, 'file:///cat_local.gif'])('mídia trocada por outra de mesmo caminho fica, ainda que um sync tenha gravado %s', async (doSync) => {
    const caminho = 'file:///cat_local.mp4';
    await repo.save(Exercise.restore({ ...gravado, mediaLocal: doSync }));
    const comMidia = { mediaLocal: caminho, aberto: { ...aberto, mediaLocal: caminho } };

    expect((await salvar(comMidia)).mediaLocal).toBe(doSync); // não mexeu na mídia: vale o gravado
    expect((await salvar({ ...comMidia, midiaLocalEscolhida: true })).mediaLocal).toBe(caminho);
  });

  it('só um texto: liga a marca, e o que não foi mexido fica como o catálogo gravou', async () => {
    expect(await salvar({ category: 'Meu Jeito' })).toMatchObject({
      name: 'Mesa Flexora', groupMuscles: ['Posterior', 'Panturrilha'], category: 'Meu Jeito', mediaLocal: 'catalogo.gif',
    });
    expect(await repo.foiEditadoPeloUsuario('cat')).toBe(true);
  });

  it('o nome, ainda que só no acento, e um campo esvaziado valem como o usuário deixou', async () => {
    expect(await salvar({ name: 'Lég Curl', equipment: '' })).toMatchObject({ name: 'Lég Curl', normalizedName: 'leg curl', equipment: null });
  });
});
