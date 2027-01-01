import { FLEXAO_ID, FLEXAO_ID_ANTIGO } from '../../domain/exercises/exercicioUnificado';
import { type MetodoExercicio,METODOS_EXERCICIO, TreinoExercicio, type TreinoExercicioPrimitives } from '../../domain/treinos/entities/TreinoExercicio';
import type { TreinoExercicioRepository } from '../../domain/treinos/repositories/TreinoExercicioRepository';
import { nowIso } from '../../shared/utils/syncStamp';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

interface TreinoExercicioRow {
  id: string;
  treino_id: string;
  exercicio_id: string;
  ordem: number;
  series_recomendadas: number | null;
  execucoes_recomendadas: number | null;
  carga_padrao: number | null;
  tempo_descanso_segundos: number | null;
  metodo: string | null;
  grupo_id: string | null;
  duracao_recomendada_segundos: number | null;
  distancia_recomendada_metros: number | null;
  intensidade_recomendada: number | null;
  execucoes_maximas?: number | null;
  rir_alvo?: number | null;
}

export class SQLiteTreinoExercicioRepository implements TreinoExercicioRepository {
  constructor(private readonly database: SQLiteDatabaseClient) {}

  async save(treinoExercicio: TreinoExercicio): Promise<void> {
    const p = treinoExercicio.toPrimitives();

    await this.database.run(
      `INSERT INTO treino_exercicios (id, treino_id, exercicio_id, ordem, series_recomendadas, execucoes_recomendadas, carga_padrao, tempo_descanso_segundos, metodo, grupo_id, duracao_recomendada_segundos, distancia_recomendada_metros, intensidade_recomendada, execucoes_maximas, rir_alvo, updated_at, deleted_at, dirty)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 1)
       ON CONFLICT(id) DO UPDATE SET
         treino_id = excluded.treino_id,
         exercicio_id = excluded.exercicio_id,
         ordem = excluded.ordem,
         series_recomendadas = excluded.series_recomendadas,
         execucoes_recomendadas = excluded.execucoes_recomendadas,
         carga_padrao = excluded.carga_padrao,
         tempo_descanso_segundos = excluded.tempo_descanso_segundos,
         metodo = excluded.metodo,
         grupo_id = excluded.grupo_id,
         duracao_recomendada_segundos = excluded.duracao_recomendada_segundos,
         distancia_recomendada_metros = excluded.distancia_recomendada_metros,
         intensidade_recomendada = excluded.intensidade_recomendada,
         execucoes_maximas = excluded.execucoes_maximas,
         rir_alvo = excluded.rir_alvo,
         updated_at = excluded.updated_at,
         deleted_at = NULL,
         dirty = 1`,
      [p.id, p.treinoId, p.exercicioId, p.ordem, p.seriesRecomendadas ?? null, p.execucoesRecomendadas ?? null, p.cargaPadrao ?? null, p.tempoDescansoSegundos ?? null, p.metodo, p.grupoId ?? null, p.duracaoRecomendadaSegundos ?? null, p.distanciaRecomendadaMetros ?? null, p.intensidadeRecomendada ?? null, p.execucoesMaximas ?? null, p.rirAlvo ?? null, nowIso()]
    );
  }

  async listByTreinoId(treinoId: string): Promise<TreinoExercicio[]> {
    const rows = await this.database.getAll<TreinoExercicioRow>(
      'SELECT id, treino_id, exercicio_id, ordem, series_recomendadas, execucoes_recomendadas, carga_padrao, tempo_descanso_segundos, metodo, grupo_id, duracao_recomendada_segundos, distancia_recomendada_metros, intensidade_recomendada, execucoes_maximas, rir_alvo FROM treino_exercicios WHERE treino_id = ? AND deleted_at IS NULL ORDER BY ordem ASC',
      [treinoId]
    );

    return rows.map((row) => TreinoExercicio.restore(mapRowToPrimitives(row)));
  }

  async findById(id: string): Promise<TreinoExercicio | null> {
    const row = await this.database.getFirst<TreinoExercicioRow>(
      'SELECT id, treino_id, exercicio_id, ordem, series_recomendadas, execucoes_recomendadas, carga_padrao, tempo_descanso_segundos, metodo, grupo_id, duracao_recomendada_segundos, distancia_recomendada_metros, intensidade_recomendada, execucoes_maximas, rir_alvo FROM treino_exercicios WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [id]
    );

    return row ? TreinoExercicio.restore(mapRowToPrimitives(row)) : null;
  }

  async findByTreinoIdAndExercicioId(
    treinoId: string,
    exercicioId: string
  ): Promise<TreinoExercicio | null> {
    const row = await this.database.getFirst<TreinoExercicioRow>(
      'SELECT id, treino_id, exercicio_id, ordem, series_recomendadas, execucoes_recomendadas, carga_padrao, tempo_descanso_segundos, metodo, grupo_id, duracao_recomendada_segundos, distancia_recomendada_metros, intensidade_recomendada, execucoes_maximas, rir_alvo FROM treino_exercicios WHERE treino_id = ? AND exercicio_id = ? AND deleted_at IS NULL LIMIT 1',
      [treinoId, exercicioId]
    );

    return row ? TreinoExercicio.restore(mapRowToPrimitives(row)) : null;
  }

  async countByTreinoId(treinoId: string): Promise<number> {
    const row = await this.database.getFirst<{ count: number }>(
      'SELECT COUNT(*) as count FROM treino_exercicios WHERE treino_id = ? AND deleted_at IS NULL',
      [treinoId]
    );

    return row?.count ?? 0;
  }

  async maxOrdemByTreinoId(treinoId: string): Promise<number> {
    const row = await this.database.getFirst<{ max: number | null }>(
      'SELECT MAX(ordem) as max FROM treino_exercicios WHERE treino_id = ?',
      [treinoId]
    );
    return row?.max ?? 0;
  }

  async findTombstonedId(treinoId: string, exercicioId: string): Promise<string | null> {
    const row = await this.database.getFirst<{ id: string }>(
      'SELECT id FROM treino_exercicios WHERE treino_id = ? AND exercicio_id = ? AND deleted_at IS NOT NULL LIMIT 1',
      [treinoId, exercicioId]
    );
    return row?.id ?? null;
  }

  async countAllByTreino(): Promise<Record<string, number>> {
    const rows = await this.database.getAll<{ treino_id: string; count: number }>(
      'SELECT treino_id, COUNT(*) as count FROM treino_exercicios WHERE deleted_at IS NULL GROUP BY treino_id',
      []
    );

    return Object.fromEntries(rows.map((r) => [r.treino_id, r.count]));
  }

  async updateOrdem(id: string, ordem: number): Promise<void> {
    await this.database.run(
      'UPDATE treino_exercicios SET ordem = ?, updated_at = ?, dirty = 1 WHERE id = ?',
      [ordem, nowIso(), id]
    );
  }

  /** Faixa de repetições (teto) e esforço alvo do exercício na ficha. */
  async updateFaixa(id: string, execucoesMaximas: number | null, rirAlvo: number | null): Promise<void> {
    await this.database.run(
      'UPDATE treino_exercicios SET execucoes_maximas = ?, rir_alvo = ?, updated_at = ?, dirty = 1 WHERE id = ?',
      [execucoesMaximas, rirAlvo, nowIso(), id],
    );
  }

  async updateRecomendacoes(id: string, seriesRecomendadas: number | null, execucoesRecomendadas: number | null, cargaPadrao: number | null, tempoDescansoSegundos: number | null): Promise<void> {
    await this.database.run(
      'UPDATE treino_exercicios SET series_recomendadas = ?, execucoes_recomendadas = ?, carga_padrao = ?, tempo_descanso_segundos = ?, updated_at = ?, dirty = 1 WHERE id = ?',
      [seriesRecomendadas ?? null, execucoesRecomendadas ?? null, cargaPadrao ?? null, tempoDescansoSegundos ?? null, nowIso(), id]
    );
  }

  async updateMetodoGrupo(id: string, metodo: MetodoExercicio, grupoId: string | null): Promise<void> {
    await this.database.run(
      'UPDATE treino_exercicios SET metodo = ?, grupo_id = ?, updated_at = ?, dirty = 1 WHERE id = ?',
      [metodo, grupoId ?? null, nowIso(), id]
    );
  }

  async delete(id: string): Promise<void> {
    await this.database.run('UPDATE treino_exercicios SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?', [nowIso(), nowIso(), id]);
  }

  async deleteByTreinoId(treinoId: string): Promise<void> {
    await this.database.run('UPDATE treino_exercicios SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE treino_id = ? AND deleted_at IS NULL', [nowIso(), nowIso(), treinoId]);
  }

  async deleteByExercicioId(exercicioId: string): Promise<void> {
    await this.database.run('UPDATE treino_exercicios SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE exercicio_id = ? AND deleted_at IS NULL', [nowIso(), nowIso(), exercicioId]);
  }

  async getDirty(): Promise<import('@academia/contracts').TreinoExercicioSyncRow[]> {
    const rows = await this.database.getAll<{
      id: string; treino_id: string; exercicio_id: string; ordem: number;
      series_recomendadas: number | null; execucoes_recomendadas: number | null;
      carga_padrao: number | null; tempo_descanso_segundos: number | null;
      metodo: string; grupo_id: string | null;
      duracao_recomendada_segundos: number | null; distancia_recomendada_metros: number | null; intensidade_recomendada: number | null;
      execucoes_maximas: number | null; rir_alvo: number | null;
      updated_at: string | null; deleted_at: string | null;
    }>(
      `SELECT id, treino_id, exercicio_id, ordem, series_recomendadas, execucoes_recomendadas,
              carga_padrao, tempo_descanso_segundos, metodo, grupo_id,
              duracao_recomendada_segundos, distancia_recomendada_metros, intensidade_recomendada,
              execucoes_maximas, rir_alvo, updated_at, deleted_at
       FROM treino_exercicios WHERE dirty = 1`
    );
    return rows.map((r) => ({
      id: r.id, treinoId: r.treino_id, exercicioId: r.exercicio_id, ordem: r.ordem,
      seriesRecomendadas: r.series_recomendadas, execucoesRecomendadas: r.execucoes_recomendadas,
      cargaPadrao: r.carga_padrao, tempoDescansoSegundos: r.tempo_descanso_segundos,
      metodo: r.metodo, grupoId: r.grupo_id,
      duracaoRecomendadaSegundos: r.duracao_recomendada_segundos, distanciaRecomendadaMetros: r.distancia_recomendada_metros, intensidadeRecomendada: r.intensidade_recomendada,
      execucoesMaximas: r.execucoes_maximas, rirAlvo: r.rir_alvo,
      updatedAt: r.updated_at ?? new Date().toISOString(), deletedAt: r.deleted_at,
    }));
  }

  /**
   * A flexão já teve dois IDs, e um treino do servidor pode ter os dois, cada um com o seu item.
   * Fica o que está em uso; entre dois em uso, o de menor ID, como na migração, para todo aparelho
   * escolher o mesmo. O outro vai para o ID antigo, excluído, e sobe assim. Devolve `r` como deve ser gravado.
   */
  private async semRepetirFlexao(
    r: import('@academia/contracts').TreinoExercicioSyncRow
  ): Promise<import('@academia/contracts').TreinoExercicioSyncRow> {
    const outro = await this.database.getFirst<{ id: string; deleted_at: string | null }>(
      'SELECT id, deleted_at FROM treino_exercicios WHERE treino_id = ? AND exercicio_id = ? AND id <> ?',
      [r.treinoId, FLEXAO_ID, r.id]
    );
    if (!outro) return r;
    const emUso = r.deletedAt === null;
    const perdeu = emUso === (outro.deleted_at === null) ? outro.id < r.id : !emUso;
    const agora = new Date().toISOString();

    // `r` pode já estar aqui como o repetido de uma rodada anterior.
    await this.database.run(
      'DELETE FROM treino_exercicios WHERE treino_id = ? AND (exercicio_id = ? OR id = ?)', [r.treinoId, FLEXAO_ID_ANTIGO, r.id]
    );
    if (perdeu) return { ...r, exercicioId: FLEXAO_ID_ANTIGO, updatedAt: emUso ? agora : r.updatedAt, deletedAt: r.deletedAt ?? agora };
    await this.database.run(
      `UPDATE treino_exercicios SET exercicio_id = ?,
         dirty = CASE WHEN deleted_at IS NULL THEN 1 ELSE dirty END,
         updated_at = CASE WHEN deleted_at IS NULL THEN ? ELSE updated_at END,
         deleted_at = COALESCE(deleted_at, ?)
       WHERE id = ?`,
      [FLEXAO_ID_ANTIGO, agora, agora, outro.id]
    );
    return r;
  }

  async applyServerRows(rows: import('@academia/contracts').TreinoExercicioSyncRow[]): Promise<void> {
    for (const recebido of rows) {
      const r = recebido.exercicioId === FLEXAO_ID ? await this.semRepetirFlexao(recebido) : recebido;
      // Guarda LWW: linha local dirty mais nova nunca e sobrescrita pelo echo-back.
      // Segunda clausula ON CONFLICT cobre o UNIQUE(treino_id, exercicio_id):
      // o servidor pode mandar o mesmo par com outro id (re-adicao em outro
      // device); nada referencia treino_exercicios.id, entao trocar o id
      // in-place e seguro.
      await this.database.run(
        `INSERT INTO treino_exercicios
           (id, treino_id, exercicio_id, ordem, series_recomendadas, execucoes_recomendadas,
            carga_padrao, tempo_descanso_segundos, metodo, grupo_id, duracao_recomendada_segundos,
            distancia_recomendada_metros, intensidade_recomendada, updated_at, deleted_at, dirty, server_rev)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1)
         ON CONFLICT(id) DO UPDATE SET
           treino_id = excluded.treino_id,
           exercicio_id = excluded.exercicio_id,
           ordem = excluded.ordem,
           series_recomendadas = excluded.series_recomendadas,
           execucoes_recomendadas = excluded.execucoes_recomendadas,
           carga_padrao = excluded.carga_padrao,
           tempo_descanso_segundos = excluded.tempo_descanso_segundos,
           metodo = excluded.metodo,
           grupo_id = excluded.grupo_id,
           duracao_recomendada_segundos = excluded.duracao_recomendada_segundos,
           distancia_recomendada_metros = excluded.distancia_recomendada_metros,
           intensidade_recomendada = excluded.intensidade_recomendada,
           updated_at = excluded.updated_at,
           deleted_at = excluded.deleted_at,
           dirty = 0,
           server_rev = 1
         WHERE treino_exercicios.dirty = 0 OR treino_exercicios.updated_at IS NULL OR excluded.updated_at >= treino_exercicios.updated_at
         ON CONFLICT(treino_id, exercicio_id) DO UPDATE SET
           id = excluded.id,
           ordem = excluded.ordem,
           series_recomendadas = excluded.series_recomendadas,
           execucoes_recomendadas = excluded.execucoes_recomendadas,
           carga_padrao = excluded.carga_padrao,
           tempo_descanso_segundos = excluded.tempo_descanso_segundos,
           metodo = excluded.metodo,
           grupo_id = excluded.grupo_id,
           duracao_recomendada_segundos = excluded.duracao_recomendada_segundos,
           distancia_recomendada_metros = excluded.distancia_recomendada_metros,
           intensidade_recomendada = excluded.intensidade_recomendada,
           updated_at = excluded.updated_at,
           deleted_at = excluded.deleted_at,
           dirty = 0,
           server_rev = 1
         WHERE treino_exercicios.dirty = 0 OR treino_exercicios.updated_at IS NULL OR excluded.updated_at >= treino_exercicios.updated_at`,
        [r.id, r.treinoId, r.exercicioId, r.ordem, r.seriesRecomendadas, r.execucoesRecomendadas,
         r.cargaPadrao, r.tempoDescansoSegundos, r.metodo, r.grupoId, r.duracaoRecomendadaSegundos, r.distanciaRecomendadaMetros, r.intensidadeRecomendada, r.updatedAt, r.deletedAt]
      );

      // A faixa vai num segundo passo: um servidor antigo não manda esses campos
      // e, nesse caso, o que o aparelho guarda fica como está. Só vale quando a
      // linha do servidor foi a que venceu acima.
      if (r.execucoesMaximas !== undefined || r.rirAlvo !== undefined) {
        await this.database.run(
          `UPDATE treino_exercicios SET execucoes_maximas = ?, rir_alvo = ?
           WHERE id = ? AND dirty = 0 AND updated_at = ?`,
          [r.execucoesMaximas ?? null, r.rirAlvo ?? null, r.id, r.updatedAt]
        );
      }
      // O repetido que estava em uso foi excluído aqui: o servidor ainda não sabe.
      if (r.deletedAt !== recebido.deletedAt) await this.database.run('UPDATE treino_exercicios SET dirty = 1 WHERE id = ?', [r.id]);
    }
  }
}

const VALID_METODO = new Set<string>(METODOS_EXERCICIO);
function toMetodo(v: string | null): MetodoExercicio {
  return (v && VALID_METODO.has(v)) ? v as MetodoExercicio : 'normal';
}

function mapRowToPrimitives(row: TreinoExercicioRow): TreinoExercicioPrimitives {
  return {
    id: row.id,
    treinoId: row.treino_id,
    exercicioId: row.exercicio_id,
    ordem: row.ordem,
    seriesRecomendadas: row.series_recomendadas ?? null,
    execucoesRecomendadas: row.execucoes_recomendadas ?? null,
    cargaPadrao: row.carga_padrao ?? null,
    tempoDescansoSegundos: row.tempo_descanso_segundos ?? null,
    metodo: toMetodo(row.metodo),
    grupoId: row.grupo_id ?? null,
    duracaoRecomendadaSegundos: row.duracao_recomendada_segundos ?? null,
    distanciaRecomendadaMetros: row.distancia_recomendada_metros ?? null,
    intensidadeRecomendada: row.intensidade_recomendada ?? null,
    ...(row.execucoes_maximas != null && { execucoesMaximas: row.execucoes_maximas }),
    ...(row.rir_alvo != null && { rirAlvo: row.rir_alvo }),
  };
}
