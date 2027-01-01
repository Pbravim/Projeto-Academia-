import { afterEach, describe, expect, it, vi } from 'vitest';

import { Exercise } from '../../../domain/exercises/entities/Exercise';
import { InMemoryExerciseRepository } from '../../../infrastructure/exercises/InMemoryExerciseRepository';

import { ListExercisesUseCase } from './ListExercisesUseCase';

function exercicio(id: string, name: string) {
  return Exercise.create({ id, name, groupMuscles: ['Peito'], isCustom: false, createdAt: new Date('2026-01-01') });
}

afterEach(() => vi.restoreAllMocks());

describe('ListExercisesUseCase — ordenação do catálogo', () => {
  it('ordena por nome ignorando acento e caixa', async () => {
    const repo = new InMemoryExerciseRepository();
    for (const [id, nome] of [['1', 'Supino'], ['2', 'Élevação lateral'], ['3', 'agachamento'], ['4', 'Barra fixa']] as const) {
      await repo.save(exercicio(id, nome));
    }
    const nomes = (await new ListExercisesUseCase(repo).execute()).map((e) => e.name);
    expect(nomes).toEqual(['agachamento', 'Barra fixa', 'Élevação lateral', 'Supino']);
  });

  it('não chama localeCompare ao ordenar o catálogo', async () => {
    const repo = new InMemoryExerciseRepository();
    for (let i = 0; i < 30; i += 1) await repo.save(exercicio(`e${i}`, `Exercício ${String.fromCharCode(90 - (i % 26))}${i}`));
    const espiao = vi.spyOn(String.prototype, 'localeCompare');
    await new ListExercisesUseCase(repo).execute();
    expect(espiao).not.toHaveBeenCalled();
  });
});
