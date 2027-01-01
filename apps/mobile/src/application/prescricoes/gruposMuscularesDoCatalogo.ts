import type { ExercicioDePrescricao } from '@academia/contracts';

import { ehProvisorio } from '../../domain/exercises/entities/Exercise';
import type { ExerciseRepository } from '../../domain/exercises/repositories/ExerciseRepository';

import { GRUPO_DO_EXERCICIO_PRESCRITO } from './IniciarSessaoPrescritaUseCase';
import { idLocalDoExercicioPrescrito } from './sessaoPrescritaNaSessaoNormal';

/**
 * Grupos musculares dos exercícios de uma ficha recebida, pelo catálogo do aparelho: a API não os
 * manda. Exercício próprio do personal só tem grupo se o aluno já o classificou no aparelho.
 */
export function gruposMuscularesDoCatalogo(repositorio: Pick<ExerciseRepository, 'findByIds'>) {
  return async (contaId: string, exercicios: ExercicioDePrescricao[]): Promise<Map<string, string[]>> => {
    const idLocal = ({ id, proprio }: ExercicioDePrescricao) => proprio ? idLocalDoExercicioPrescrito(contaId, id) : id;
    const encontrados = exercicios.length ? await repositorio.findByIds([...new Set(exercicios.map(idLocal))]) : [];
    const grupos = new Map(encontrados.map((exercicio) => exercicio.toPrimitives())
      .filter((exercicio) => !ehProvisorio(exercicio))
      .map(({ id, groupMuscles }) => [id, groupMuscles.filter((grupo) => grupo !== GRUPO_DO_EXERCICIO_PRESCRITO)]));
    return new Map(exercicios.map((exercicio) => [exercicio.id, grupos.get(idLocal(exercicio)) ?? []]));
  };
}
