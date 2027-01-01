import { beforeEach, expect, it, vi } from 'vitest';

import { ListExercisesUseCase } from '../../../application/exercises/use-cases/ListExercisesUseCase';
import { UpdateExerciseUseCase } from '../../../application/exercises/use-cases/UpdateExerciseUseCase';
import { Exercise } from '../../../domain/exercises/entities/Exercise';
import { InMemoryExerciseRepository } from '../../../infrastructure/exercises/InMemoryExerciseRepository';
import { act, renderHook } from '../../../test/renderHook';

import { type ExerciseCatalogControllerDependencies, useExerciseCatalogController } from './useExerciseCatalogController';

vi.mock('expo-file-system', () => ({ File: vi.fn(), Paths: { document: 'file:///documents/' } }));
vi.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'pt-BR' }] }));
vi.mock('expo-sqlite', () => ({}));
vi.mock('expo-image-manipulator', () => ({ ImageManipulator: { manipulate: vi.fn() }, SaveFormat: { JPEG: 'jpeg' } }));
vi.mock('expo-video', () => ({ createVideoPlayer: vi.fn() }));
vi.mock('../../shared/exerciseMedia', () => ({ invalidateMediaCache: vi.fn(), customThumbUri: vi.fn() }));

/** #277, com o caso de uso de verdade: o catálogo é atualizado entre abrir e salvar o formulário. */

const doCatalogo = (name: string, normalizedName: string) => Exercise.restore({
  id: 'cat', name, normalizedName, groupMuscles: ['Peito', 'Triceps'], category: 'Composto', equipment: 'Elastico', loadUnit: 'kg',
  isCustom: false, createdAt: 'x', updatedAt: 'x', mediaOnline: null, mediaLocal: null, musculoAlvo: ['Peitoral'], movementPattern: null,
  stabilizers: [], executionType: null, nameVariations: [], primaryEquipment: null, secondaryEquipment: null, catalogVersion: 1, trackingType: 'reps_load',
});

let repo: InMemoryExerciseRepository;
beforeEach(async () => {
  repo = new InMemoryExerciseRepository();
  await repo.save(doCatalogo('Flexao Velha', 'flexao velha'));
});

async function abrirFormulario() {
  const dependencies = {
    updateExercise: new UpdateExerciseUseCase({ exerciseRepository: repo, now: () => new Date() }),
    listExercises: new ListExercisesUseCase(repo), getUltimasExecucoesValidas: { execute: async () => new Map() },
    exerciseRepository: repo, logger: { error: vi.fn() },
  } as unknown as ExerciseCatalogControllerDependencies;
  const { result } = await renderHook(() => useExerciseCatalogController(dependencies, vi.fn()));
  await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 0); }); });
  await act(async () => { result.current.onSelectEdit(result.current.exercises[0]); });
  return result;
}

it.each([
  ['trocada por outra de mesmo caminho: fica a do usuário', true, '/cat_local.mp4'],
  ['não mexida: vale o que o sync gravou', false, null],
])('mídia %s', async (_caso, escolheu, esperada) => {
  const comMidia = (mediaLocal: string | null) => Exercise.restore({ ...doCatalogo('Flexao Velha', 'flexao velha').toPrimitives(), mediaLocal });
  await repo.save(comMidia('/cat_local.mp4'));
  const result = await abrirFormulario();

  await repo.save(comMidia(null)); // um sync com o formulário aberto
  if (escolheu) await act(async () => { result.current.onChangeMediaLocal('/cat_local.mp4'); });
  await act(async () => { await result.current.onSubmit(); });

  expect(result.current.errorMessage).toBeNull();
  expect((await repo.findById('cat'))?.toPrimitives().mediaLocal).toBe(esperada);
});

it('salvar só a mídia não liga a marca nem desfaz o nome que o catálogo acabou de trazer', async () => {
  const result = await abrirFormulario();

  await repo.upsertCatalogExercise(doCatalogo('Flexao Nova', 'flexao nova'), [], []);
  await act(async () => { result.current.onChangeMediaLocal('/minha.mp4'); });
  await act(async () => { await result.current.onSubmit(); });

  expect(result.current.errorMessage).toBeNull();
  expect((await repo.findById('cat'))?.toPrimitives()).toMatchObject({ name: 'Flexao Nova', mediaLocal: '/minha.mp4' });
  expect(await repo.foiEditadoPeloUsuario('cat')).toBe(false);
});
