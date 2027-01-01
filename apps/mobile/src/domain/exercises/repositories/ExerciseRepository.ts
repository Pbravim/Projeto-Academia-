import type { Exercise } from '../entities/Exercise';

export interface ListExercisesOptions {
  limit?: number;
  offset?: number;
}

export interface SaveExerciseOptions {
  /** Liga a marca que protege o exercício do catálogo das próximas atualizações; nunca a desliga. */
  editadoPeloUsuario?: boolean;
}

export interface ExerciseRepository {
  save(exercise: Exercise, options?: SaveExerciseOptions): Promise<void>;
  /** Exercício do catálogo que o usuário editou. */
  foiEditadoPeloUsuario(id: string): Promise<boolean>;
  list(options?: ListExercisesOptions): Promise<Exercise[]>;
  findById(id: string): Promise<Exercise | null>;
  findByIds(ids: string[]): Promise<Exercise[]>;
  findByNormalizedName(normalizedName: string): Promise<Exercise | null>;
  delete(id: string): Promise<void>;
  /** Edição feita pela pessoa: muda a data e sobe para a conta. Para arquivo obtido sozinho, `gravarMidiaBaixada`. */
  updateMedia(id: string, mediaOnline: string | null, mediaLocal: string | null): Promise<void>;
  /**
   * Troca o caminho de um arquivo que não existe pelo do que está no aparelho. Não é uma edição: não muda a data nem
   * marca para envio, senão a linha venceria edições feitas em outros aparelhos. Sem efeito se o caminho já mudou.
   */
  corrigirMidiaLocal(id: string, perdida: string, achada: string): Promise<void>;
  /**
   * O arquivo baixado de `mediaOnline`. Também não é uma edição. Devolve `false`, sem gravar, se o exercício já tem
   * arquivo, se a URL mudou durante o download ou se ele foi excluído.
   */
  gravarMidiaBaixada(id: string, mediaOnline: string, arquivo: string): Promise<boolean>;
  /** id + url dos exercícios com mídia remota ainda sem arquivo local — consulta leve para o boot. */
  listComMidiaPendente(): Promise<{ id: string; mediaOnline: string }[]>;

  // Search
  findByNameOrVariation(query: string): Promise<Exercise[]>;

  // Typed alternatives — equivalent exercises (same movement, same muscles)
  listEquivalentAlternativas(exercicioId: string): Promise<Exercise[]>;
  addEquivalentAlternativa(exercicioId: string, alternativaId: string): Promise<void>;

  // Typed alternatives — same muscle group, different movement
  listMuscleGroupAlternativas(exercicioId: string): Promise<Exercise[]>;
  addMuscleGroupAlternativa(exercicioId: string, alternativaId: string): Promise<void>;

  // Legacy untyped alternatives (kept for backward compatibility)
  listAlternativas(exercicioId: string): Promise<Exercise[]>;
  addAlternativa(exercicioId: string, alternativaId: string): Promise<void>;
  removeAlternativa(exercicioId: string, alternativaId: string): Promise<void>;

  // Seed upsert — only used by ExerciseSeedLoader; never overwrites is_custom=true exercises
  // nor what the user sees in a catalog exercise they edited
  // `idsDaCarga`: exercícios que a mesma carga grava; só eles podem ceder o nome, porque o recebem de volta.
  upsertCatalogExercise(
    exercise: Exercise, equivalentIds: string[], muscleGroupIds: string[], idsDaCarga?: ReadonlySet<string>
  ): Promise<void>;
}
