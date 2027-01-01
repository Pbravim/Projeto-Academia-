import { describe, expect, it, vi } from 'vitest';

import type { ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';
import { act, renderHook } from '../../../test/renderHook';
import { buildExerciseCatalogViewModel } from '../presenters/buildExerciseCatalogViewModel';

import { type ExerciseCatalogControllerDependencies, useExerciseCatalogController } from './useExerciseCatalogController';

vi.mock('expo-file-system', () => ({ File: vi.fn(), Paths: { document: 'file:///documents/' } }));
vi.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'pt-BR' }] }));
vi.mock('expo-sqlite', () => ({}));
vi.mock('expo-image-manipulator', () => ({ ImageManipulator: { manipulate: vi.fn() }, SaveFormat: { JPEG: 'jpeg' } }));
vi.mock('expo-video', () => ({ createVideoPlayer: vi.fn() }));
vi.mock('../../shared/exerciseMedia', () => ({ invalidateMediaCache: vi.fn(), customThumbUri: vi.fn() }));

/** O catálogo grava os nomes sem acento; a tela mostra com acento, e isso não pode virar uma edição do nome. */

const flexao: ExercisePrimitives = {
  id: 'e1', name: 'Flexao de Braco com Elastico', normalizedName: 'flexao de braco com elastico', groupMuscles: ['Peito', 'Triceps'],
  category: 'Composto', equipment: 'Elastico', loadUnit: 'kg', isCustom: false, createdAt: 'x', updatedAt: 'x', mediaOnline: null,
  mediaLocal: null, musculoAlvo: [], movementPattern: null, stabilizers: [], executionType: null, nameVariations: [],
  primaryEquipment: null, secondaryEquipment: null, catalogVersion: 0, trackingType: 'reps_load',
};

async function editar() {
  const atualizar = vi.fn(async (entrada: { name: string }) => ({ ...flexao, name: entrada.name }));
  const dependencies = {
    updateExercise: { execute: atualizar }, listExercises: { execute: async () => [flexao] },
    getUltimasExecucoesValidas: { execute: async () => new Map() },
    exerciseRepository: { listAlternativas: async () => [] }, logger: { error: vi.fn() },
  } as unknown as ExerciseCatalogControllerDependencies;
  const { result } = await renderHook(() => useExerciseCatalogController(dependencies, vi.fn()));
  await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 0); }); });
  await act(async () => { result.current.onSelectEdit(flexao); });
  return { result, atualizar };
}

describe('Editar exercício — acentos', () => {
  it('o campo Nome abre com acento', async () => {
    const { result } = await editar();
    expect(result.current.draft.name).toBe('Flexão de Braço com Elástico');
  });

  it('salvar sem mexer no nome mantém o nome gravado', async () => {
    const { result, atualizar } = await editar();
    await act(async () => { result.current.onChangeField('equipment', 'Cabo'); });
    await act(async () => { await result.current.onSubmit(); });
    expect(atualizar).toHaveBeenCalledWith(expect.objectContaining({ id: 'e1', name: 'Flexao de Braco com Elastico', equipment: 'Cabo' }));
    expect(result.current.feedbackMessage).toContain('Flexão de Braço com Elástico');
  });

  it('um espaço a mais no nome não conta como mudança', async () => {
    const { result, atualizar } = await editar();
    await act(async () => { result.current.onChangeField('name', ' Flexão de  Braço com Elástico '); });
    await act(async () => { await result.current.onSubmit(); });
    expect(atualizar).toHaveBeenCalledWith(expect.objectContaining({ name: 'Flexao de Braco com Elastico' }));
  });

  it('o nome que a pessoa mudou é gravado como ela escreveu', async () => {
    const { result, atualizar } = await editar();
    await act(async () => { result.current.onChangeField('name', 'Flexão com Faixa'); });
    await act(async () => { await result.current.onSubmit(); });
    expect(atualizar).toHaveBeenCalledWith(expect.objectContaining({ name: 'Flexão com Faixa' }));
  });
});

describe('Cartões do catálogo — acentos', () => {
  it('a linha de grupos sai com acento, e no idioma da tela', () => {
    const subtitulo = (locale: 'pt-BR' | 'en-US') => buildExerciseCatalogViewModel([flexao], new Map(), 'nome', locale).cards[0].subtitle;
    expect(subtitulo('pt-BR')).toBe('Peito, Tríceps · Composto');
    expect(subtitulo('en-US')).toMatch(/^Chest, Triceps · /);
  });

  it('o grupo da seção continua com o valor gravado: é por ele que a lista filtra', () => {
    expect(buildExerciseCatalogViewModel([flexao]).sections.map(({ groupMuscle }) => groupMuscle)).toEqual(['Peito', 'Triceps']);
  });
});
