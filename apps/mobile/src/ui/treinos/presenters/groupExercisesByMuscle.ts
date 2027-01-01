import type { ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';
import { ordenarPorTexto } from '../../../domain/shared/ordenarPorTexto';

const GROUP_ORDER = [
  'Peito', 'Costas', 'Ombros', 'Biceps', 'Triceps',
  'Quadriceps', 'Posterior', 'Gluteos', 'Panturrilha',
  'Abdomen', 'Trapezio', 'Antebraco',
];

interface Opcoes {
  /**
   * Conta o exercício em cada músculo que ele trabalha, como a aba Exercícios. Sem isto
   * (resultado de busca), ele aparece uma vez só, no músculo principal.
   */
  todosOsGrupos?: boolean;
}

export function groupExercisesByMuscle(
  exercises: ExercisePrimitives[], { todosOsGrupos = false }: Opcoes = {},
): { group: string; items: ExercisePrimitives[] }[] {
  const byGroup = new Map<string, ExercisePrimitives[]>();
  for (const ex of exercises) {
    const [principal = 'Outros', ...outros] = ex.groupMuscles;
    for (const group of new Set(todosOsGrupos ? [principal, ...outros] : [principal])) {
      const list = byGroup.get(group) ?? [];
      list.push(ex);
      byGroup.set(group, list);
    }
  }
  return Array.from(byGroup.entries())
    .sort(([a], [b]) => {
      const ai = GROUP_ORDER.indexOf(a), bi = GROUP_ORDER.indexOf(b);
      const ao = ai === -1 ? GROUP_ORDER.length : ai;
      const bo = bi === -1 ? GROUP_ORDER.length : bi;
      return ao !== bo ? ao - bo : a.localeCompare(b);
    })
    .map(([group, items]) => ({
      group,
      items: ordenarPorTexto(items, (item) => item.name),
    }));
}
