import { ehProvisorio, Exercise, type ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';
import type { ExerciseRepository } from '../../../domain/exercises/repositories/ExerciseRepository';
import { DuplicateExerciseError } from '../errors/DuplicateExerciseError';
import { ExerciseNotFoundError } from '../errors/ExerciseNotFoundError';

export interface UpdateExerciseInput {
  id: string;
  name: string;
  groupMuscles: string[];
  category: string;
  equipment?: string;
  mediaOnline?: string;
  mediaLocal?: string;
  musculoAlvo?: string[];
  movementPattern?: string;
  executionType?: 'Unilateral' | 'Bilateral' | 'Can Be Both';
  primaryEquipment?: string;
  secondaryEquipment?: string;
}

/** O que a tela edita e o catálogo sobrescreveria. Mídia fica de fora: a atualização já nunca a troca. */
const CAMPOS_EDITAVEIS = [
  'name', 'groupMuscles', 'category', 'equipment', 'musculoAlvo', 'movementPattern', 'executionType', 'primaryEquipment', 'secondaryEquipment',
] as const satisfies readonly (keyof ExercisePrimitives)[];

const mudouConteudo = (antes: ExercisePrimitives, depois: ExercisePrimitives): boolean =>
  CAMPOS_EDITAVEIS.some((campo) => JSON.stringify(antes[campo]) !== JSON.stringify(depois[campo]));

interface UpdateExerciseUseCaseDependencies {
  exerciseRepository: ExerciseRepository;
  now: () => Date;
}

/** Atualiza nome, grupo muscular, categoria ou equipamento de um exercicio existente. */
export class UpdateExerciseUseCase {
  constructor(private readonly dependencies: UpdateExerciseUseCaseDependencies) {}

  /**
   * A verificacao de duplicata so e feita quando o nome normalizado muda.
   * @throws {ExerciseNotFoundError} exercicio nao encontrado
   * @throws {ExerciseValidationError} dados inválidos
   * @throws {DuplicateExerciseError} novo nome já pertence a outro exercicio
   */
  async execute(input: UpdateExerciseInput): Promise<ExercisePrimitives> {
    const current = await this.dependencies.exerciseRepository.findById(input.id);

    if (!current) {
      throw new ExerciseNotFoundError(input.id);
    }

    const currentPrimitives = current.toPrimitives();
    const updated = Exercise.update(currentPrimitives, input, this.dependencies.now());
    const updatedPrimitives = updated.toPrimitives();

    if (updatedPrimitives.normalizedName !== currentPrimitives.normalizedName) {
      const existing = await this.dependencies.exerciseRepository.findByNormalizedName(
        updatedPrimitives.normalizedName
      );

      if (existing) {
        throw new DuplicateExerciseError(updatedPrimitives.name);
      }
    }

    await this.dependencies.exerciseRepository.save(updated, {
      // O provisório só guarda o lugar: mesmo editado, recebe o exercício de verdade quando ele chega.
      editadoPeloUsuario: !currentPrimitives.isCustom && !ehProvisorio(currentPrimitives) && mudouConteudo(currentPrimitives, updatedPrimitives),
    });

    return updatedPrimitives;
  }
}
