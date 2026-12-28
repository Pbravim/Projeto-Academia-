import { describe, expect, it, vi } from 'vitest';

import { Exercise } from '../../../domain/exercises/entities/Exercise';
import type { ExerciseRepository } from '../../../domain/exercises/repositories/ExerciseRepository';

import { ListExercisesUseCase } from './ListExercisesUseCase';

const exercicio = (id: string, name: string) =>
  Exercise.create({ id, name, groupMuscles: ['Peito'], createdAt: new Date('2026-01-01') });

describe('ListExercisesUseCase — reaproveita a lista ordenada', () => {
  it('não reordena quando o repositório devolve o mesmo catálogo', async () => {
    const catalogo = [exercicio('b', 'Supino'), exercicio('a', 'Agachamento')];
    const toPrimitives = vi.spyOn(catalogo[0], 'toPrimitives');
    const repo = { list: vi.fn().mockResolvedValue(catalogo) } as unknown as ExerciseRepository;
    const useCase = new ListExercisesUseCase(repo);

    const primeira = await useCase.execute();
    const segunda = await useCase.execute();

    expect(primeira.map((e) => e.name)).toEqual(['Agachamento', 'Supino']);
    expect(segunda).toEqual(primeira);
    expect(toPrimitives).toHaveBeenCalledOnce();
  });

  it('entrega uma lista nova a cada chamada, para ninguém alterar a do outro', async () => {
    const catalogo = [exercicio('a', 'Agachamento')];
    const repo = { list: vi.fn().mockResolvedValue(catalogo) } as unknown as ExerciseRepository;
    const useCase = new ListExercisesUseCase(repo);

    const primeira = await useCase.execute();
    primeira.push(exercicio('z', 'Zottman').toPrimitives());
    const segunda = await useCase.execute();

    expect(segunda).not.toBe(primeira);
    expect(segunda.map((e) => e.name)).toEqual(['Agachamento']);
  });

  it('reordena quando o repositório devolve outro catálogo', async () => {
    const repo = {
      list: vi.fn()
        .mockResolvedValueOnce([exercicio('a', 'Agachamento')])
        .mockResolvedValueOnce([exercicio('a', 'Agachamento'), exercicio('r', 'Rosca')]),
    } as unknown as ExerciseRepository;
    const useCase = new ListExercisesUseCase(repo);

    await useCase.execute();
    const segunda = await useCase.execute();

    expect(segunda.map((e) => e.name)).toEqual(['Agachamento', 'Rosca']);
  });

  it('a leitura paginada não usa a lista guardada', async () => {
    const repo = {
      list: vi.fn()
        .mockResolvedValueOnce([exercicio('a', 'Agachamento'), exercicio('r', 'Rosca')])
        .mockResolvedValueOnce([exercicio('r', 'Rosca')]),
    } as unknown as ExerciseRepository;
    const useCase = new ListExercisesUseCase(repo);

    await useCase.execute();
    const pagina = await useCase.execute({ limit: 1, offset: 1 });

    expect(pagina.map((e) => e.name)).toEqual(['Rosca']);
  });
});
