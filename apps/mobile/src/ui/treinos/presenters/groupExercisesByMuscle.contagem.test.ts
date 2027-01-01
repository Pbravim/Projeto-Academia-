import { describe, expect, it } from 'vitest';

import type { ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';
import { buildExerciseCatalogViewModel } from '../../exercises/presenters/buildExerciseCatalogViewModel';

import { groupExercisesByMuscle } from './groupExercisesByMuscle';

const ex = (id: string, groupMuscles: string[]) => ({
  id, name: id, groupMuscles, category: '', equipment: null, trackingType: 'reps_load', mediaLocal: null, mediaOnline: null,
}) as unknown as ExercisePrimitives;

const exercicios = [ex('Rosca', ['Biceps']), ex('Remada', ['Costas', 'Biceps']), ex('Agachamento', ['Quadriceps', 'Gluteos'])];
const contagem = (grupos: { group: string; items: unknown[] }[]) => Object.fromEntries(grupos.map((g) => [g.group, g.items.length]));

describe('groupExercisesByMuscle: mesma contagem do catálogo', () => {
  it('com todos os grupos, conta o exercício em cada músculo que ele trabalha, como a aba Exercícios', () => {
    const catalogo = buildExerciseCatalogViewModel(exercicios, new Map());
    const doCatalogo = Object.fromEntries(catalogo.sections.map((s) => [s.groupMuscle, s.cards.length]));
    expect(contagem(groupExercisesByMuscle(exercicios, { todosOsGrupos: true }))).toEqual(doCatalogo);
    expect(doCatalogo).toMatchObject({ Biceps: 2, Gluteos: 1 });
  });

  it('sem a opção (resultado de busca), cada exercício aparece uma vez só', () => {
    expect(contagem(groupExercisesByMuscle(exercicios))).toEqual({ Costas: 1, Biceps: 1, Quadriceps: 1 });
  });
});
