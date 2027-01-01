import type { Exercise } from '../entities/Exercise';

export interface ListExercisesOptions {
  limit?: number;
  offset?: number;
}

export interface SaveExerciseOptions {
  /** Liga a marca que protege o exercício do catálogo das próximas atualizações; nunca a desliga. */
  editadoPeloUsuario?: boolean;
  /** A pessoa trocou ou removeu a mídia. `false`: a gravada fica, mesmo que tenha mudado desde a leitura. Ausente: compara. */
  midiaLocalMudou?: boolean;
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
  /** Edição feita pela pessoa: muda a data e sobe para a conta. Para arquivo baixado, `gravarMidiaBaixada`. */
  updateMedia(id: string, mediaOnline: string | null, mediaLocal: string | null): Promise<void>;
  /**
   * O arquivo baixado de `mediaOnline`. É só deste aparelho: não muda a data, não marca para envio nem muda o que a conta
   * guarda. Não grava se o exercício já tem arquivo que vale, se a URL mudou durante o download ou se ele foi excluído.
   * `descartar`: o arquivo que sobrou (o recusado ou o de uma URL anterior) e que nenhum exercício usa.
   */
  gravarMidiaBaixada(id: string, mediaOnline: string, arquivo: string): Promise<{ gravada: boolean; descartar: string | null }>;
  /**
   * Confere os arquivos deste aparelho com o disco: religa o que existe e esquece o que não existe (banco restaurado de um
   * backup, versão anterior do app). Não é edição. Devolve os arquivos religados.
   * @throws se a pasta de mídias não pôde ser lida: nada foi conferido.
   */
  repararArquivosLocais(): Promise<string[]>;
  /** id + url dos exercícios com mídia remota ainda sem arquivo local dessa URL — consulta leve para o boot. */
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
