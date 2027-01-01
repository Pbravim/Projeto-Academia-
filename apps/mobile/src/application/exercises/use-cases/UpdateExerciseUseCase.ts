import { ehProvisorio, Exercise, type ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';
import type { ExerciseRepository } from '../../../domain/exercises/repositories/ExerciseRepository';
import { normalizeText } from '../../../shared/utils/normalizeText';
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
  /**
   * O exercício como o formulário o abriu. O que o usuário não mexeu fica como está gravado agora: a carga do
   * catálogo pode ter terminado com o formulário aberto.
   */
  aberto?: ExercisePrimitives;
  /** O usuário escolheu um arquivo neste formulário. O caminho não basta: trocar um mp4 por outro mantém o mesmo. */
  midiaLocalEscolhida?: boolean;
}

/** O que a tela edita e o catálogo sobrescreveria. Mídia fica de fora: a atualização já nunca a troca. */
const CAMPOS_EDITAVEIS = [
  'name', 'groupMuscles', 'category', 'equipment', 'musculoAlvo', 'movementPattern', 'executionType', 'primaryEquipment', 'secondaryEquipment',
] as const satisfies readonly (keyof ExercisePrimitives)[];

const mudou = (campo: keyof ExercisePrimitives, antes: ExercisePrimitives, depois: ExercisePrimitives): boolean =>
  JSON.stringify(antes[campo]) !== JSON.stringify(depois[campo]);

const mudouConteudo = (antes: ExercisePrimitives, depois: ExercisePrimitives): boolean =>
  CAMPOS_EDITAVEIS.some((campo) => mudou(campo, antes, depois));

/** Só o que o usuário mudou desde que abriu o formulário entra por cima do que está gravado. */
function aplicarEdicao(atual: ExercisePrimitives, { aberto, midiaLocalEscolhida, ...input }: UpdateExerciseInput, agora: Date): Exercise {
  const pedido = Exercise.update(aberto ?? atual, input, agora);
  if (!aberto) return pedido;
  const depois = pedido.toPrimitives();
  const mudancas = Object.fromEntries(
    [...CAMPOS_EDITAVEIS, 'mediaOnline' as const, 'mediaLocal' as const]
      .filter((campo) => mudou(campo, aberto, depois) || (campo === 'mediaLocal' && midiaLocalEscolhida && depois.mediaLocal !== null))
      .map((campo) => [campo, depois[campo]])
  ) as Partial<ExercisePrimitives>;
  const name = mudancas.name ?? atual.name;
  return Exercise.restore({ ...atual, ...mudancas, normalizedName: normalizeText(name), updatedAt: depois.updatedAt });
}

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
    const updated = aplicarEdicao(currentPrimitives, input, this.dependencies.now());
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
