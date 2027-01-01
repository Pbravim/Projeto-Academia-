import { Exercise, type ExercisePrimitives, VERSAO_PROVISORIA } from '../../domain/exercises/entities/Exercise';
import type { ExerciseRepository, ListExercisesOptions, SaveExerciseOptions } from '../../domain/exercises/repositories/ExerciseRepository';
import { normalizeText } from '../../shared/utils/normalizeText';
import { nowIso } from '../../shared/utils/syncStamp';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import {
  cederNome, comSinonimo, comSufixo, comSufixoLivre, devolverNomeAoCatalogo, foiEditadoPeloUsuario, logoDepoisDe, reservarNomeDoCatalogo,
} from './reservarNomeDoCatalogo';

interface ExerciseRow {
  id: string;
  name: string;
  normalized_name: string;
  group_muscle: string;
  category: string;
  equipment: string | null;
  load_unit: 'kg';
  is_custom: number;
  created_at: string;
  updated_at: string;
  media_online: string | null;
  media_local: string | null;
  musculo_alvo: string | null;
  movement_pattern: string | null;
  stabilizers: string | null;
  execution_type: string | null;
  name_variations: string | null;
  primary_equipment: string | null;
  secondary_equipment: string | null;
  catalog_version: number;
  tracking_type: string | null;
}

/** O baixado de uma URL que não é mais a do exercício não vale. */
const arquivoValido = (t: string) => `(${t}.arquivo_local IS NOT NULL AND (${t}.arquivo_local_origem IS NULL OR ${t}.arquivo_local_origem IS ${t}.media_online))`;
/**
 * A mídia que este aparelho mostra: o arquivo dele ou, na falta, a embutida no app. Em `media_local`, um `file://` é só o
 * que a conta guarda, e volta para ela como veio (#297).
 */
const midiaExibida = (t = 'exercises') =>
  `CASE WHEN ${arquivoValido(t)} THEN ${t}.arquivo_local WHEN ${t}.media_local NOT LIKE 'file://%' THEN ${t}.media_local END`;

const EXERCISE_COLUMNS = `id, name, normalized_name, group_muscle, category, equipment,
       load_unit, is_custom, created_at, updated_at, media_online, ${midiaExibida()} AS media_local,
       musculo_alvo, movement_pattern, stabilizers, execution_type,
       name_variations, primary_equipment, secondary_equipment, catalog_version, tracking_type`;

/** A data que decide o conflito, como no servidor (`lwwTime`): a maior entre a da edição e a da exclusão. */
const relogio = (tabela: 'excluded' | 'exercises') => `MAX(${tabela}.updated_at, COALESCE(${tabela}.deleted_at, ''))`;

/** O disco deste aparelho. As regras estão em `midiaProvisoria.ts`. */
export interface DiscoDeMidias {
  reencontrar(
    exercicios: { id: string; arquivoLocal: string | null; daConta: string | null }[], religarTodos: boolean,
  ): { id: string; de: string | null; para: string | null }[] | null;
  apagar(uri: string): void;
}

const SEM_DISCO: DiscoDeMidias = { reencontrar: () => null, apagar: () => undefined };

/** Ligada pela migração que criou `arquivo_local`. */
const CHAVE_RELIGAR = 'midia.religar';

const ehArquivo = (midia: string | null | undefined): midia is string => midia?.startsWith('file://') ?? false;

export class SQLiteExerciseRepository implements ExerciseRepository {
  constructor(
    private readonly database: SQLiteDatabaseClient,
    /** Salvar ou excluir um exercício pode encerrar um aviso de renomeação que está na tela. */
    private readonly aoSalvarOuExcluir: () => void = () => undefined,
    private readonly disco: DiscoDeMidias = SEM_DISCO,
  ) {}

  // Catálogo inteiro já lido (500+ linhas, três JSON.parse cada). Toda tela que
  // lista exercícios pede a mesma coisa; só relê depois de uma gravação.
  private catalogoEmMemoria: Exercise[] | null = null;
  private geracaoDoCatalogo = 0;

  private descartarCatalogoEmMemoria(): void {
    this.catalogoEmMemoria = null;
    this.geracaoDoCatalogo += 1;
  }

  private async gravando<T>(gravacao: () => Promise<T>): Promise<T> {
    try {
      return await gravacao();
    } finally {
      this.descartarCatalogoEmMemoria();
    }
  }

  async save(exercise: Exercise, options?: SaveExerciseOptions): Promise<void> {
    await this.gravando(() => this.saveSemCache(exercise, options?.editadoPeloUsuario ?? false, options?.midiaLocalMudou));
    this.aoSalvarOuExcluir();
  }

  private async saveSemCache(exercise: Exercise, editadoPeloUsuario: boolean, midiaLocalMudou?: boolean): Promise<void> {
    const p = exercise.toPrimitives();
    const nomeAnterior = await this.nomeGravado(p.id);
    // O caminho escolhido também vai para `media_local`: é o que a conta guarda e o que um app anterior lê.
    const arquivoLocal = ehArquivo(p.mediaLocal) ? p.mediaLocal : null;
    const midiaMudou = midiaLocalMudou === undefined ? `excluded.media_local IS NOT ${midiaExibida()}` : String(Number(midiaLocalMudou));
    // NUNCA usar INSERT OR REPLACE aqui: o REPLACE deleta a linha e o ON DELETE
    // CASCADE das tabelas de alternativas apaga todos os links do exercício.
    await this.database.run(
      `INSERT INTO exercises (
         id, name, normalized_name, group_muscle, category, equipment,
         load_unit, is_custom, created_at, updated_at, media_online, media_local,
         musculo_alvo, movement_pattern, stabilizers, execution_type,
         name_variations, primary_equipment, secondary_equipment, catalog_version,
         tracking_type, editado_pelo_usuario, arquivo_local, deleted_at, dirty
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 1)
       ON CONFLICT(id) DO UPDATE SET
         name                = excluded.name,
         normalized_name     = excluded.normalized_name,
         group_muscle        = excluded.group_muscle,
         category            = excluded.category,
         equipment           = excluded.equipment,
         load_unit           = excluded.load_unit,
         is_custom           = excluded.is_custom,
         updated_at          = excluded.updated_at,
         media_online        = excluded.media_online,
         media_local         = CASE WHEN ${midiaMudou} THEN excluded.media_local ELSE exercises.media_local END,
         arquivo_local       = CASE WHEN ${midiaMudou} THEN excluded.arquivo_local ELSE exercises.arquivo_local END,
         arquivo_local_origem = CASE WHEN ${midiaMudou} THEN NULL ELSE exercises.arquivo_local_origem END,
         musculo_alvo        = excluded.musculo_alvo,
         movement_pattern    = excluded.movement_pattern,
         stabilizers         = excluded.stabilizers,
         execution_type      = excluded.execution_type,
         name_variations     = excluded.name_variations,
         primary_equipment   = excluded.primary_equipment,
         secondary_equipment = excluded.secondary_equipment,
         catalog_version     = excluded.catalog_version,
         tracking_type       = excluded.tracking_type,
         editado_pelo_usuario = MAX(exercises.editado_pelo_usuario, excluded.editado_pelo_usuario),
         nome_antes_do_catalogo = CASE WHEN excluded.name = exercises.name THEN exercises.nome_antes_do_catalogo END,
         deleted_at          = NULL,
         dirty               = 1`,
      [
        p.id, p.name, p.normalizedName, serializeGroupMuscles(p.groupMuscles), p.category, p.equipment,
        p.loadUnit, p.isCustom ? 1 : 0, p.createdAt, p.updatedAt,
        p.mediaOnline, p.mediaLocal,
        JSON.stringify(p.musculoAlvo),
        p.movementPattern,
        JSON.stringify(p.stabilizers),
        p.executionType,
        JSON.stringify(p.nameVariations),
        p.primaryEquipment,
        p.secondaryEquipment,
        p.catalogVersion,
        p.trackingType,
        editadoPeloUsuario ? 1 : 0,
        arquivoLocal,
      ]
    );
    if (nomeAnterior !== null && nomeAnterior !== p.normalizedName) await devolverNomeAoCatalogo(this.database, nomeAnterior);
  }

  async list(options?: ListExercisesOptions): Promise<Exercise[]> {
    const SELECT = `SELECT ${EXERCISE_COLUMNS}
       FROM exercises WHERE deleted_at IS NULL ORDER BY normalized_name ASC`;

    if (options?.limit != null) {
      const rows = await this.database.getAll<ExerciseRow>(
        `${SELECT} LIMIT ? OFFSET ?`,
        [options.limit, options.offset ?? 0]
      );
      return rows.map((row) => Exercise.restore(mapRowToPrimitives(row)));
    }

    if (this.catalogoEmMemoria) return this.catalogoEmMemoria;

    const geracao = this.geracaoDoCatalogo;
    const rows = await this.database.getAll<ExerciseRow>(SELECT);
    const catalogo = rows.map((row) => Exercise.restore(mapRowToPrimitives(row)));
    // Uma gravação no meio da leitura deixa este resultado possivelmente velho: não guarda.
    if (geracao === this.geracaoDoCatalogo) this.catalogoEmMemoria = catalogo;
    return catalogo;
  }

  async findById(id: string): Promise<Exercise | null> {
    const row = await this.database.getFirst<ExerciseRow>(
      `SELECT ${EXERCISE_COLUMNS}
       FROM exercises WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
      [id]
    );

    return row ? Exercise.restore(mapRowToPrimitives(row)) : null;
  }

  async findByIds(ids: string[]): Promise<Exercise[]> {
    if (ids.length === 0) return [];
    const placeholders = ids.map(() => '?').join(', ');
    const rows = await this.database.getAll<ExerciseRow>(
      `SELECT ${EXERCISE_COLUMNS}
       FROM exercises WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
      ids
    );
    return rows.map((row) => Exercise.restore(mapRowToPrimitives(row)));
  }

  async findByNormalizedName(normalizedName: string): Promise<Exercise | null> {
    const row = await this.database.getFirst<ExerciseRow>(
      `SELECT ${EXERCISE_COLUMNS}
       FROM exercises WHERE normalized_name = ? AND deleted_at IS NULL LIMIT 1`,
      [normalizedName]
    );

    return row ? Exercise.restore(mapRowToPrimitives(row)) : null;
  }

  async findByNameOrVariation(query: string): Promise<Exercise[]> {
    const q = `%${query.toLowerCase()}%`;
    const rows = await this.database.getAll<ExerciseRow>(
      `SELECT ${EXERCISE_COLUMNS}
       FROM exercises
       WHERE deleted_at IS NULL
         AND (normalized_name LIKE ?
              OR (name_variations IS NOT NULL AND LOWER(name_variations) LIKE ?)
              OR (equipment IS NOT NULL AND LOWER(equipment) LIKE ?)
              OR (primary_equipment IS NOT NULL AND LOWER(primary_equipment) LIKE ?))
       ORDER BY normalized_name ASC`,
      [q, q, q, q]
    );
    return rows.map((row) => Exercise.restore(mapRowToPrimitives(row)));
  }

  async foiEditadoPeloUsuario(id: string): Promise<boolean> {
    return foiEditadoPeloUsuario(this.database, id);
  }

  private async nomeGravado(id: string): Promise<string | null> {
    const linha = await this.database.getFirst<{ normalized_name: string }>('SELECT normalized_name FROM exercises WHERE id = ?', [id]);
    return linha?.normalized_name ?? null;
  }

  async delete(id: string): Promise<void> {
    await this.gravando(() => this.deleteSemCache(id));
    this.aoSalvarOuExcluir();
  }

  private async deleteSemCache(id: string): Promise<void> {
    const nomeAnterior = await this.nomeGravado(id);
    await this.database.run(
      'UPDATE exercises SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?',
      [nowIso(), nowIso(), id]
    );
    if (nomeAnterior !== null) await devolverNomeAoCatalogo(this.database, nomeAnterior);
  }

  async listComMidiaPendente(): Promise<{ id: string; mediaOnline: string }[]> {
    const rows = await this.database.getAll<{ id: string; media_online: string }>(
      `SELECT id, media_online FROM exercises
       WHERE media_online IS NOT NULL AND deleted_at IS NULL AND (${midiaExibida()}) IS NULL`
    );
    return rows.map((r) => ({ id: r.id, mediaOnline: r.media_online }));
  }

  async updateMedia(id: string, mediaOnline: string | null, mediaLocal: string | null): Promise<void> {
    return this.gravando(() => this.updateMediaSemCache(id, mediaOnline, mediaLocal));
  }

  private async updateMediaSemCache(id: string, mediaOnline: string | null, mediaLocal: string | null): Promise<void> {
    await this.database.run(
      `UPDATE exercises SET media_online = ?, media_local = ?, arquivo_local = ?, arquivo_local_origem = NULL, updated_at = ?, dirty = 1
       WHERE id = ?`,
      [mediaOnline, mediaLocal, ehArquivo(mediaLocal) ? mediaLocal : null, nowIso(), id]
    );
  }

  async gravarMidiaBaixada(id: string, mediaOnline: string, arquivo: string): Promise<{ gravada: boolean; descartar: string | null }> {
    const anterior = await this.arquivoLocal(id);
    const gravada = await this.gravando(() => this.database.runWithChanges(
      `UPDATE exercises SET arquivo_local = ?, arquivo_local_origem = ?
       WHERE id = ? AND media_online = ? AND deleted_at IS NULL AND arquivo_local IS ? AND NOT ${arquivoValido('exercises')}`,
      [arquivo, mediaOnline, id, mediaOnline, anterior],
    )) > 0;
    const sobra = gravada ? anterior : arquivo;
    return { gravada, descartar: sobra !== null && !await this.arquivoEmUso(sobra, id) ? sobra : null };
  }

  private async arquivoLocal(id: string): Promise<string | null> {
    return (await this.database.getFirst<{ arquivo_local: string | null }>('SELECT arquivo_local FROM exercises WHERE id = ?', [id]))?.arquivo_local ?? null;
  }

  /** Compara pelo nome. Em outro exercício ainda sem arquivo, conta também o caminho pelo qual ele pode ser religado. */
  private async arquivoEmUso(uri: string, id: string): Promise<boolean> {
    const nome = `/${uri.split('/').pop() ?? ''}`;
    return (await this.database.getFirst(
      `SELECT 1 FROM exercises WHERE deleted_at IS NULL
         AND substr(CASE WHEN id = ? THEN arquivo_local ELSE COALESCE(arquivo_local, media_local) END, -length(?)) = ? LIMIT 1`,
      [id, nome, nome],
    )) !== null;
  }

  async repararArquivosLocais(): Promise<string[]> {
    const religarTodos = (await this.database.getFirst('SELECT 1 FROM settings WHERE key = ?', [CHAVE_RELIGAR])) !== null;
    const linhas = await this.database.getAll<{
      id: string; arquivo_local: string | null; media_local: string | null; valido: number;
    }>(
      `SELECT id, arquivo_local, media_local, ${arquivoValido('exercises')} AS valido FROM exercises
       WHERE deleted_at IS NULL AND (? OR arquivo_local IS NOT NULL OR media_local LIKE 'file://%')`,
      [Number(religarTodos)],
    );

    for (const { id, arquivo_local: arquivo } of linhas.filter((l) => l.arquivo_local !== null && !l.valido)) {
      if (!await this.trocarArquivoLocal({ id, de: arquivo, para: null }) || arquivo === null) continue;
      if (!await this.arquivoEmUso(arquivo, id)) this.disco.apagar(arquivo);
    }

    const trocas = this.disco.reencontrar(
      linhas.filter((l) => l.arquivo_local === null || l.valido).map((l) => ({ id: l.id, arquivoLocal: l.arquivo_local, daConta: l.media_local })),
      religarTodos,
    );
    if (!trocas) return []; // pasta ilegível: tenta na próxima
    const religados: string[] = [];
    for (const troca of trocas) {
      const daConta = linhas.find((l) => l.id === troca.id)?.media_local ?? null;
      if (await this.trocarArquivoLocal(troca, daConta) && troca.para) religados.push(troca.para);
    }
    if (religarTodos) await this.database.run('DELETE FROM settings WHERE key = ?', [CHAVE_RELIGAR]);
    return religados;
  }

  /** Sem efeito se a pessoa trocou ou removeu a mídia, ou se um download terminou, desde a leitura. Não é edição. */
  private async trocarArquivoLocal(
    { id, de, para }: { id: string; de: string | null; para: string | null }, daConta?: string | null,
  ): Promise<boolean> {
    // O da galeria não tem origem: a troca da URL não o descarta.
    const mantemOrigem = para !== null && !para.includes(`/${id}_local`);
    return await this.gravando(() => this.database.runWithChanges(
      `UPDATE exercises SET arquivo_local = ?, arquivo_local_origem = ${mantemOrigem ? 'arquivo_local_origem' : 'NULL'}
       WHERE id = ? AND arquivo_local IS ? ${daConta === undefined ? '' : 'AND media_local IS ?'}`,
      [para, id, de, ...(daConta === undefined ? [] : [daConta])],
    )) > 0;
  }

  async listAlternativas(exercicioId: string): Promise<Exercise[]> {
    const rows = await this.database.getAll<ExerciseRow>(
      `SELECT e.id, e.name, e.normalized_name, e.group_muscle, e.category, e.equipment,
              e.load_unit, e.is_custom, e.created_at, e.updated_at, e.media_online, ${midiaExibida('e')} AS media_local,
              e.musculo_alvo, e.movement_pattern, e.stabilizers, e.execution_type,
              e.name_variations, e.primary_equipment, e.secondary_equipment, e.catalog_version
       FROM exercises e
       JOIN exercise_alternatives ea ON ea.alternativa_id = e.id
       WHERE ea.exercicio_id = ? AND ea.deleted_at IS NULL AND e.deleted_at IS NULL
       ORDER BY e.name ASC`,
      [exercicioId]
    );
    return rows.map((row) => Exercise.restore(mapRowToPrimitives(row)));
  }

  async addAlternativa(exercicioId: string, alternativaId: string): Promise<void> {
    await this.database.run(
      `INSERT INTO exercise_alternatives (exercicio_id, alternativa_id, updated_at, deleted_at, dirty) VALUES (?, ?, ?, NULL, 1) ON CONFLICT(exercicio_id, alternativa_id) DO UPDATE SET updated_at = excluded.updated_at, deleted_at = NULL, dirty = 1`,
      [exercicioId, alternativaId, nowIso()]
    );
  }

  async removeAlternativa(exercicioId: string, alternativaId: string): Promise<void> {
    await this.database.run(
      'UPDATE exercise_alternatives SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE exercicio_id = ? AND alternativa_id = ?',
      [nowIso(), nowIso(), exercicioId, alternativaId]
    );
  }

  async listEquivalentAlternativas(exercicioId: string): Promise<Exercise[]> {
    const rows = await this.database.getAll<ExerciseRow>(
      `SELECT e.id, e.name, e.normalized_name, e.group_muscle, e.category, e.equipment,
              e.load_unit, e.is_custom, e.created_at, e.updated_at, e.media_online, ${midiaExibida('e')} AS media_local,
              e.musculo_alvo, e.movement_pattern, e.stabilizers, e.execution_type,
              e.name_variations, e.primary_equipment, e.secondary_equipment, e.catalog_version
       FROM exercises e
       JOIN exercise_equivalent_alternatives ea ON ea.alternativa_id = e.id
       WHERE ea.exercicio_id = ? AND e.deleted_at IS NULL
       ORDER BY e.name ASC`,
      [exercicioId]
    );
    return rows.map((row) => Exercise.restore(mapRowToPrimitives(row)));
  }

  async addEquivalentAlternativa(exercicioId: string, alternativaId: string): Promise<void> {
    await this.database.run(
      `INSERT INTO exercise_equivalent_alternatives (exercicio_id, alternativa_id)
       VALUES (?, ?) ON CONFLICT(exercicio_id, alternativa_id) DO NOTHING`,
      [exercicioId, alternativaId]
    );
  }

  async listMuscleGroupAlternativas(exercicioId: string): Promise<Exercise[]> {
    const rows = await this.database.getAll<ExerciseRow>(
      `SELECT e.id, e.name, e.normalized_name, e.group_muscle, e.category, e.equipment,
              e.load_unit, e.is_custom, e.created_at, e.updated_at, e.media_online, ${midiaExibida('e')} AS media_local,
              e.musculo_alvo, e.movement_pattern, e.stabilizers, e.execution_type,
              e.name_variations, e.primary_equipment, e.secondary_equipment, e.catalog_version
       FROM exercises e
       JOIN exercise_muscle_group_alternatives ea ON ea.alternativa_id = e.id
       WHERE ea.exercicio_id = ? AND e.deleted_at IS NULL
       ORDER BY e.name ASC`,
      [exercicioId]
    );
    return rows.map((row) => Exercise.restore(mapRowToPrimitives(row)));
  }

  async addMuscleGroupAlternativa(exercicioId: string, alternativaId: string): Promise<void> {
    await this.database.run(
      `INSERT INTO exercise_muscle_group_alternatives (exercicio_id, alternativa_id)
       VALUES (?, ?) ON CONFLICT(exercicio_id, alternativa_id) DO NOTHING`,
      [exercicioId, alternativaId]
    );
  }

  async upsertCatalogExercise(
    exercise: Exercise, equivalentIds: string[], muscleGroupIds: string[], idsDaCarga: ReadonlySet<string> = new Set()
  ): Promise<void> {
    return this.gravando(() => this.upsertCatalogExerciseSemCache(exercise, equivalentIds, muscleGroupIds, idsDaCarga));
  }

  private async upsertCatalogExerciseSemCache(
    exercise: Exercise, equivalentIds: string[], muscleGroupIds: string[], idsDaCarga: ReadonlySet<string>
  ): Promise<void> {
    const p = exercise.toPrimitives();
    if (await this.foiEditadoPeloUsuario(p.id)) await this.atualizarEditadoPeloUsuario(p);
    else await this.gravarDoCatalogo(p, idsDaCarga);

    for (const altId of equivalentIds) await this.addEquivalentAlternativa(p.id, altId);
    for (const altId of muscleGroupIds) await this.addMuscleGroupAlternativa(p.id, altId);
  }

  /**
   * O catálogo só mexe no que a tela não edita nem mostra como texto: o tipo de registro (corrige a forma de
   * anotar a série), a versão e a mídia que falta. Nome, grupos, músculos, equipamento, sinônimos e
   * estabilizadores ficam como o usuário os vê; exclusão, `dirty` e data da edição também não mudam.
   */
  private async atualizarEditadoPeloUsuario(
    p: { id: string; trackingType: string | null; catalogVersion: number; mediaOnline: string | null; mediaLocal: string | null }
  ): Promise<void> {
    await this.database.run(
      `UPDATE exercises SET
         tracking_type   = COALESCE(?, tracking_type),
         catalog_version = ?,
         media_online    = COALESCE(media_online, ?),
         media_local     = COALESCE(media_local, ?)
       WHERE id = ?`,
      [p.trackingType, p.catalogVersion, p.mediaOnline, p.mediaLocal, p.id]
    );
  }

  private async gravarDoCatalogo(p: ExercisePrimitives, idsDaCarga: ReadonlySet<string>): Promise<void> {
    const nome = await reservarNomeDoCatalogo(this.database, p, { idsDaCarga });
    const now = new Date().toISOString();
    // Mídia (#137): o catálogo PREENCHE o que está vazio e nunca substitui valor
    // já gravado (COALESCE com a linha existente primeiro). O schema não guarda a
    // origem da mídia: um valor existente pode ser do usuário (arquivo da galeria,
    // download, URL própria) ou o GIF embutido pelas migrations — e os seeds sem
    // mídia (null) não podem apagá-lo.
    await this.database.run(
      `INSERT INTO exercises (
         id, name, normalized_name, group_muscle, category, equipment,
         load_unit, is_custom, created_at, updated_at, media_online, media_local,
         musculo_alvo, movement_pattern, stabilizers, execution_type,
         name_variations, primary_equipment, secondary_equipment, catalog_version,
         tracking_type, deleted_at, dirty
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0)
       ON CONFLICT(id) DO UPDATE SET
         name               = excluded.name,
         normalized_name    = excluded.normalized_name,
         group_muscle       = excluded.group_muscle,
         category           = excluded.category,
         equipment          = excluded.equipment,
         musculo_alvo       = excluded.musculo_alvo,
         movement_pattern   = excluded.movement_pattern,
         stabilizers        = excluded.stabilizers,
         execution_type     = excluded.execution_type,
         name_variations    = excluded.name_variations,
         primary_equipment  = excluded.primary_equipment,
         secondary_equipment = excluded.secondary_equipment,
         catalog_version    = excluded.catalog_version,
         tracking_type      = excluded.tracking_type,
         media_online       = COALESCE(exercises.media_online, excluded.media_online),
         media_local        = COALESCE(exercises.media_local, excluded.media_local),
         updated_at         = excluded.updated_at,
         -- Excluir o provisório não é excluir o exercício, que o usuário ainda não viu.
         deleted_at         = CASE WHEN exercises.catalog_version = ${VERSAO_PROVISORIA} THEN NULL ELSE exercises.deleted_at END
       WHERE exercises.is_custom = 0
       ON CONFLICT(normalized_name) DO UPDATE SET
         name               = excluded.name,
         group_muscle       = excluded.group_muscle,
         category           = excluded.category,
         equipment          = excluded.equipment,
         musculo_alvo       = excluded.musculo_alvo,
         movement_pattern   = excluded.movement_pattern,
         stabilizers        = excluded.stabilizers,
         execution_type     = excluded.execution_type,
         name_variations    = excluded.name_variations,
         primary_equipment  = excluded.primary_equipment,
         secondary_equipment = excluded.secondary_equipment,
         catalog_version    = excluded.catalog_version,
         tracking_type      = excluded.tracking_type,
         media_online       = COALESCE(exercises.media_online, excluded.media_online),
         media_local        = COALESCE(exercises.media_local, excluded.media_local),
         updated_at         = excluded.updated_at,
         deleted_at         = NULL
       WHERE exercises.is_custom = 0`,
      [
        p.id, nome.name, nome.normalizedName, serializeGroupMuscles(p.groupMuscles), p.category, p.equipment,
        p.loadUnit, 0, p.createdAt, now,
        p.mediaOnline, p.mediaLocal,
        JSON.stringify(p.musculoAlvo),
        p.movementPattern,
        JSON.stringify(p.stabilizers),
        p.executionType,
        JSON.stringify(comSinonimo(p.nameVariations, nome.sinonimo)),
        p.primaryEquipment,
        p.secondaryEquipment,
        p.catalogVersion,
        p.trackingType,
      ]
    );
  }

  async getDirty(): Promise<import('@academia/contracts').ExerciseSyncRow[]> {
    const rows = await this.database.getAll<{
      id: string; name: string; normalized_name: string; group_muscle: string;
      category: string; equipment: string | null; load_unit: string; is_custom: number;
      media_online: string | null; media_local: string | null; musculo_alvo: string | null;
      movement_pattern: string | null; stabilizers: string | null; execution_type: string | null;
      name_variations: string | null; primary_equipment: string | null; secondary_equipment: string | null;
      catalog_version: number; tracking_type: string | null;
      created_at: string; updated_at: string; deleted_at: string | null;
    }>(
      `SELECT id, name, normalized_name, group_muscle, category, equipment, load_unit,
              is_custom, media_online, media_local, musculo_alvo,
              movement_pattern, stabilizers, execution_type, name_variations,
              primary_equipment, secondary_equipment, catalog_version, tracking_type,
              created_at, updated_at, deleted_at
       FROM exercises WHERE dirty = 1 AND is_custom = 1`
    );
    return rows.map((r) => ({
      id: r.id, name: r.name, normalizedName: r.normalized_name,
      groupMuscle: r.group_muscle, category: r.category, equipment: r.equipment,
      loadUnit: r.load_unit, isCustom: Boolean(r.is_custom),
      mediaOnline: r.media_online, mediaLocal: r.media_local, musculoAlvo: r.musculo_alvo,
      movementPattern: r.movement_pattern, stabilizers: r.stabilizers,
      executionType: r.execution_type, nameVariations: r.name_variations,
      primaryEquipment: r.primary_equipment, secondaryEquipment: r.secondary_equipment,
      catalogVersion: r.catalog_version, trackingType: r.tracking_type,
      createdAt: r.created_at, updatedAt: r.updated_at, deletedAt: r.deleted_at,
    }));
  }

  async applyServerRows(rows: import('@academia/contracts').ExerciseSyncRow[]): Promise<void> {
    return this.gravando(() => this.applyServerRowsSemCache(rows));
  }

  /**
   * O catálogo do servidor só muda quando alguém o importa de novo; o do app vem
   * com a versão instalada. Um pull completo não pode trazer de volta nome e
   * sinônimos antigos: a assinatura do seed já está gravada e nada os corrigiria.
   */
  private async catalogoLocalMaisNovo(row: import('@academia/contracts').ExerciseSyncRow): Promise<boolean> {
    if (row.isCustom) return false;
    const local = await this.database.getFirst<{ catalog_version: number }>(
      'SELECT catalog_version FROM exercises WHERE id = ? AND is_custom = 0',
      [row.id]
    );
    return local !== null && local.catalog_version > row.catalogVersion;
  }

  /** A mesma condição do upsert em `gravarLinhaDoServidor`: linha que não seria gravada não pode tirar o nome de ninguém. */
  private async servidorPerdeParaLocal(row: import('@academia/contracts').ExerciseSyncRow): Promise<boolean> {
    return (await this.database.getFirst(
      `SELECT id FROM exercises WHERE id = ? AND dirty <> 0 AND ${relogio('exercises')} > MAX(?, ?) AND catalog_version <> ${VERSAO_PROVISORIA}`,
      [row.id, row.updatedAt, row.deletedAt ?? '']
    )) !== null;
  }

  private async applyServerRowsSemCache(rows: import('@academia/contracts').ExerciseSyncRow[]): Promise<void> {
    for (const incoming of rows) {
      if (await this.catalogoLocalMaisNovo(incoming)) continue;
      if (!incoming.isCustom) {
        if (await this.foiEditadoPeloUsuario(incoming.id)) {
          await this.atualizarEditadoPeloUsuario(incoming);
          continue;
        }
        if (await this.servidorPerdeParaLocal(incoming)) continue;
        const nome = await reservarNomeDoCatalogo(this.database, incoming, 'servidor');
        await this.gravarLinhaDoServidor({
          ...incoming, name: nome.name, normalizedName: nome.normalizedName,
          nameVariations: nome.sinonimo === null
            ? incoming.nameVariations
            : JSON.stringify(comSinonimo(JSON.parse(incoming.nameVariations ?? '[]') as string[], nome.sinonimo)),
        });
        continue;
      }
      if (await this.servidorPerdeParaLocal(incoming)) continue;
      // UNIQUE(normalized_name): dois devices podem criar customs homônimos com
      // ids distintos. Sem tratamento, o INSERT estoura e aborta o pull inteiro
      // (e o antigo REPLACE apagava o custom local em silêncio).
      const clash = await this.database.getFirst<{ id: string; name: string; is_custom: number; updated_at: string; deleted_at: string | null }>(
        'SELECT id, name, is_custom, updated_at, deleted_at FROM exercises WHERE normalized_name = ? AND id <> ?',
        [incoming.normalizedName, incoming.id]
      );
      if (clash?.deleted_at) {
        // Sem `dirty` nem data nova: reenviada como recente, a exclusão venceria uma edição feita depois dela.
        await cederNome(this.database, clash.id);
      } else if (clash?.is_custom === 1 && incoming.deletedAt !== null) {
        // Quem chega está excluído, e ninguém o vê (#297): o sufixo fica nele, só neste aparelho, e o exercício em
        // uso não muda. Com o ID, e não "(2)", para não ocupar um nome que a pessoa possa querer.
        await this.gravarLinhaDoServidor({ ...incoming, ...comSufixo(incoming.name, ` (${incoming.id})`) });
        continue;
      } else if (clash?.is_custom === 1) {
        // Renomeia o custom local (dirty=1: o rename sinca) e deixa a linha do
        // servidor com o nome canônico. Nada é perdido em nenhum device. A versão mais nova
        // dele pode estar adiante neste mesmo pull: a data não pode ser a de agora.
        const novo = comSufixo(clash.name, ` (${clash.id.slice(-4)})`);
        await this.database.run(
          'UPDATE exercises SET name = ?, normalized_name = ?, updated_at = ?, dirty = 1 WHERE id = ?',
          [novo.name, novo.normalizedName, logoDepoisDe(clash.updated_at), clash.id]
        );
      } else if (clash) {
        await this.receberComNomeDoCatalogo(incoming);
        continue;
      }
      await this.gravarLinhaDoServidor(incoming);
    }
  }

  /**
   * Exercício do usuário que chega com um nome que o catálogo daqui já tem (aparelho novo, ou outro que ainda
   * não atualizou): a mesma renomeação da carga, com aviso. Sobe 1 ms depois da versão recebida, então perde
   * para qualquer edição mais nova; quem a receber já a recebe com o sufixo, e ninguém renomeia de novo.
   */
  private async receberComNomeDoCatalogo(row: import('@academia/contracts').ExerciseSyncRow): Promise<void> {
    const novo = await comSufixoLivre(this.database, row.name, row.id);
    if (row.deletedAt !== null) {
      await this.gravarLinhaDoServidor({ ...row, ...novo });
      return;
    }
    const jaTinhaEsteNome = await this.nomeGravado(row.id) === novo.normalizedName;
    await this.gravarLinhaDoServidor({ ...row, ...novo, updatedAt: logoDepoisDe(row.updatedAt) });
    await this.database.run(
      'UPDATE exercises SET dirty = 1, nome_antes_do_catalogo = CASE WHEN ? THEN nome_antes_do_catalogo ELSE ? END WHERE id = ?',
      [jaTinhaEsteNome ? 1 : 0, row.name, row.id]
    );
  }

  private async gravarLinhaDoServidor(r: import('@academia/contracts').ExerciseSyncRow): Promise<void> {
    const nomeAnterior = r.isCustom ? await this.nomeGravado(r.id) : null;
    // UPSERT (não REPLACE): REPLACE dispararia o ON DELETE CASCADE das tabelas
    // de alternativas em cada pull, apagando os links locais.
    // Mídia: no catálogo vale a regra da carga (#137), preenche o vazio e nunca apaga a do aparelho. No do usuário,
    // `media_local` é guardado como veio, mesmo que o arquivo só exista em outro aparelho; o daqui é `arquivo_local`.
    await this.database.run(
      `INSERT INTO exercises
         (id, name, normalized_name, group_muscle, category, equipment, load_unit,
          is_custom, media_online, media_local, musculo_alvo,
          movement_pattern, stabilizers, execution_type, name_variations,
          primary_equipment, secondary_equipment, catalog_version, tracking_type,
          created_at, updated_at, deleted_at, dirty, server_rev)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1)
       ON CONFLICT(id) DO UPDATE SET
         name                = excluded.name,
         normalized_name     = excluded.normalized_name,
         group_muscle        = excluded.group_muscle,
         category            = excluded.category,
         equipment           = excluded.equipment,
         load_unit           = excluded.load_unit,
         is_custom           = excluded.is_custom,
         media_online        = CASE WHEN excluded.is_custom = 0 OR exercises.catalog_version = ${VERSAO_PROVISORIA} THEN COALESCE(exercises.media_online, excluded.media_online) ELSE excluded.media_online END,
         media_local         = CASE WHEN excluded.is_custom = 0 OR exercises.catalog_version = ${VERSAO_PROVISORIA} THEN COALESCE(exercises.media_local, excluded.media_local) ELSE excluded.media_local END,
         musculo_alvo        = excluded.musculo_alvo,
         movement_pattern    = excluded.movement_pattern,
         stabilizers         = excluded.stabilizers,
         execution_type      = excluded.execution_type,
         name_variations     = excluded.name_variations,
         primary_equipment   = excluded.primary_equipment,
         secondary_equipment = excluded.secondary_equipment,
         catalog_version     = excluded.catalog_version,
         tracking_type       = excluded.tracking_type,
         created_at          = excluded.created_at,
         updated_at          = excluded.updated_at,
         deleted_at          = excluded.deleted_at,
         nome_antes_do_catalogo = CASE WHEN excluded.name = exercises.name THEN exercises.nome_antes_do_catalogo END,
         dirty               = 0,
         server_rev          = 1
       WHERE exercises.dirty = 0 OR ${relogio('excluded')} >= ${relogio('exercises')}
          OR exercises.catalog_version = ${VERSAO_PROVISORIA}`,
      [r.id, r.name, r.normalizedName, r.groupMuscle, r.category, r.equipment,
       r.loadUnit, r.isCustom ? 1 : 0, r.mediaOnline, r.mediaLocal, r.musculoAlvo,
       r.movementPattern, r.stabilizers, r.executionType, r.nameVariations,
       r.primaryEquipment, r.secondaryEquipment, r.catalogVersion, r.trackingType,
       r.createdAt, r.updatedAt, r.deletedAt]
    );
    if (nomeAnterior !== null && (r.deletedAt !== null || nomeAnterior !== r.normalizedName)) {
      await devolverNomeAoCatalogo(this.database, nomeAnterior);
    }
  }

  /**
   * Treino recebido com um exercício que este aparelho não conhece (catálogo mais
   * novo que o do app): a FK desfaria o sync inteiro, e o cursor parado repetiria a
   * falha para sempre. O provisório guarda o lugar; a próxima carga do catálogo ou o
   * servidor preenche a mesma linha pelo ID.
   */
  async criarProvisoriosSeFaltarem(ids: string[]): Promise<void> {
    return this.gravando(async () => {
      for (const id of new Set(ids)) {
        if (await this.database.getFirst('SELECT id FROM exercises WHERE id = ?', [id])) continue;
        const nome = `Exercício indisponível (${id})`;
        const agora = nowIso();
        await this.database.run(
          `INSERT INTO exercises
             (id, name, normalized_name, group_muscle, category, load_unit, is_custom, catalog_version, created_at, updated_at, dirty)
           VALUES (?, ?, ?, 'Outros', 'Isolado', 'kg', 0, ${VERSAO_PROVISORIA}, ?, ?, 0)`,
          [id, nome, normalizeText(nome), agora, agora]
        );
      }
    });
  }
}

/**
 * A coluna SQL `group_muscle` permanece TEXT com vírgulas (compat com sync `ExerciseSyncRow.groupMuscle`
 * e com o catálogo embutido nas migrations); o domínio só enxerga `groupMuscles: string[]`.
 * Serialização confinada a este arquivo — ver docs/exercises/catalog-maintenance.md §2.
 */
function serializeGroupMuscles(groups: string[]): string {
  return groups.join(', ');
}

function parseGroupMuscles(value: string): string[] {
  return value.split(',').map((g) => g.trim()).filter(Boolean);
}

function mapRowToPrimitives(row: ExerciseRow): ExercisePrimitives {
  return {
    id: row.id,
    name: row.name,
    normalizedName: row.normalized_name,
    groupMuscles: parseGroupMuscles(row.group_muscle),
    category: row.category,
    equipment: row.equipment,
    loadUnit: row.load_unit,
    isCustom: row.is_custom === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    mediaOnline: row.media_online,
    mediaLocal: row.media_local,
    musculoAlvo:        row.musculo_alvo     ? (JSON.parse(row.musculo_alvo)     as string[]) : [],
    movementPattern:    row.movement_pattern ?? null,
    stabilizers:        row.stabilizers      ? (JSON.parse(row.stabilizers)      as string[]) : [],
    executionType:      row.execution_type   as ExercisePrimitives['executionType'] ?? null,
    nameVariations:     row.name_variations  ? (JSON.parse(row.name_variations)  as string[]) : [],
    primaryEquipment:   row.primary_equipment ?? null,
    secondaryEquipment: row.secondary_equipment ?? null,
    catalogVersion:     row.catalog_version ?? 0,
    trackingType:       (row.tracking_type ?? 'reps_load') as ExercisePrimitives['trackingType'],
  };
}
