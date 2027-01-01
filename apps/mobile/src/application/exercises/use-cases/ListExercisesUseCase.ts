import type { Exercise, ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';
import type { ExerciseRepository, ListExercisesOptions } from '../../../domain/exercises/repositories/ExerciseRepository';
import { ordenarPorTexto } from '../../../domain/shared/ordenarPorTexto';

/** Lista exercicios do catalogo ordenados alfabeticamente pelo nome (pt-BR). Suporta paginação via limit/offset. */
export class ListExercisesUseCase {
  // O repositório devolve o mesmo array enquanto o catálogo não muda; nesse caso
  // a lista já convertida e ordenada serve de novo.
  private ultimoCatalogo: Exercise[] | null = null;
  private ultimaLista: ExercisePrimitives[] = [];

  constructor(private readonly exerciseRepository: ExerciseRepository) {}

  async execute(options?: ListExercisesOptions): Promise<ExercisePrimitives[]> {
    const exercises = await this.exerciseRepository.list(options);
    if (options?.limit != null) return this.ordenar(exercises);

    if (exercises !== this.ultimoCatalogo) {
      this.ultimaLista = this.ordenar(exercises);
      this.ultimoCatalogo = exercises;
    }
    return this.ultimaLista.slice();
  }

  private ordenar(exercises: Exercise[]): ExercisePrimitives[] {
    return ordenarPorTexto(
      exercises.map((exercise) => exercise.toPrimitives()),
      (exercise) => exercise.name,
    );
  }
}
