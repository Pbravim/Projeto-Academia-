import { describe, expect, it } from 'vitest';

import { Exercise, type ExercisePrimitives } from '../../domain/exercises/entities/Exercise';

import { InMemoryExerciseRepository } from './InMemoryExerciseRepository';

/**
 * #137: o fake precisa reproduzir o contrato de mídia do upsert de catálogo do
 * SQLite (preenche o que está vazio, nunca substitui) — fake que sobrescreve
 * tudo deixaria a suíte cega para a regra (ver LEARNINGS, "InMemory sem UNIQUE").
 */

function catalogo(overrides: Partial<ExercisePrimitives> = {}): Exercise {
  return Exercise.restore({
    id: 'cat-137-a',
    name: 'Supino Teste 137',
    normalizedName: 'supino teste 137',
    groupMuscles: ['Peito'],
    category: 'Composto',
    equipment: null,
    loadUnit: 'kg',
    isCustom: false,
    createdAt: '2024-01-01T00:00:00.000Z',
    updatedAt: '2024-01-01T00:00:00.000Z',
    mediaOnline: null,
    mediaLocal: null,
    musculoAlvo: ['Peitoral maior'],
    movementPattern: 'Horizontal Push',
    stabilizers: [],
    executionType: 'Bilateral',
    nameVariations: [],
    primaryEquipment: 'Barbell',
    secondaryEquipment: null,
    catalogVersion: 1,
    trackingType: 'reps_load',
    ...overrides,
  });
}

async function midia(repo: InMemoryExerciseRepository) {
  const p = (await repo.findById('cat-137-a'))!.toPrimitives();
  return { mediaOnline: p.mediaOnline, mediaLocal: p.mediaLocal, name: p.name };
}

describe('#137 — InMemoryExerciseRepository.upsertCatalogExercise (contrato de mídia)', () => {
  it('preenche a mídia de um exercício de catálogo que estava sem mídia', async () => {
    const repo = new InMemoryExerciseRepository();
    await repo.upsertCatalogExercise(catalogo(), [], []);

    await repo.upsertCatalogExercise(
      catalogo({ mediaOnline: 'https://cdn.exemplo.test/novo.mp4', mediaLocal: 'PEITORAL (1)/novo.gif' }),
      [],
      []
    );

    expect(await midia(repo)).toMatchObject({
      mediaOnline: 'https://cdn.exemplo.test/novo.mp4',
      mediaLocal: 'PEITORAL (1)/novo.gif',
    });
  });

  it('não substitui a mídia que o exercício já tem, mas atualiza o resto', async () => {
    const repo = new InMemoryExerciseRepository();
    await repo.upsertCatalogExercise(catalogo(), [], []);
    await repo.updateMedia('cat-137-a', 'https://youtu.be/do-usuario', 'file:///exercises/cat-137-a.mp4');

    await repo.upsertCatalogExercise(
      catalogo({
        name: 'Supino Teste 137 (renomeado)',
        mediaOnline: 'https://cdn.exemplo.test/novo.mp4',
        mediaLocal: 'PEITORAL (1)/novo.gif',
      }),
      [],
      []
    );

    expect(await midia(repo)).toEqual({
      mediaOnline: 'https://youtu.be/do-usuario',
      mediaLocal: 'file:///exercises/cat-137-a.mp4',
      name: 'Supino Teste 137 (renomeado)',
    });
  });

  it('seed sem mídia não apaga a mídia existente', async () => {
    const repo = new InMemoryExerciseRepository();
    await repo.upsertCatalogExercise(catalogo({ mediaLocal: 'PEITORAL (1)/antigo.gif' }), [], []);

    await repo.upsertCatalogExercise(catalogo({ catalogVersion: 2 }), [], []);

    expect((await midia(repo)).mediaLocal).toBe('PEITORAL (1)/antigo.gif');
  });
});
