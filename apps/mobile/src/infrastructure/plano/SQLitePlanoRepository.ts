import { DIAS_SEMANA, type DiaSemana } from '../../domain/plano/entities/DiaSemana';
import type { BlocoPlano, ObjetivoBloco, Plano, RegraProgressao } from '../../domain/plano/entities/Plano';
import type { PlanoRepository } from '../../domain/plano/repositories/PlanoRepository';
import type { PlanoSemanal } from '../../domain/plano/repositories/PlanoSemanalRepository';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

interface PlanoRow { id: string; nome: string; data_inicio: string | null; bloco_aplicado_id: string | null }
interface BlocoRow { id: string; nome: string; ordem: number; objetivo: string; semanas: number | null; regra: string }
interface DiaRow { dia_semana: string; treino_id: string | null }

function semanaVazia(): PlanoSemanal {
  return Object.fromEntries(DIAS_SEMANA.map((d) => [d, null])) as PlanoSemanal;
}

function paraSemana(rows: DiaRow[]): PlanoSemanal {
  const semana = semanaVazia();
  for (const row of rows) {
    if (DIAS_SEMANA.includes(row.dia_semana as DiaSemana)) semana[row.dia_semana as DiaSemana] = row.treino_id ?? null;
  }
  return semana;
}

/**
 * Plano em blocos sobre o Plano da Semana que já existia. `plano_semanal`
 * continua sendo a semana em uso (é o que todo o resto do app lê); a semana
 * modelo dos OUTROS blocos fica em `plano_bloco_dias`. Trocar de bloco é
 * guardar uma e carregar a outra — nunca há duas cópias da mesma semana.
 */
export class SQLitePlanoRepository implements PlanoRepository {
  constructor(
    private readonly db: SQLiteDatabaseClient,
    private readonly agora: () => string = () => new Date().toISOString(),
  ) {}

  async getAtivo(): Promise<Plano | null> {
    const plano = await this.db.getFirst<PlanoRow>(
      `SELECT id, nome, data_inicio, bloco_aplicado_id FROM planos
       WHERE ativo = 1 AND deleted_at IS NULL ORDER BY created_at LIMIT 1`,
    );
    if (!plano) return null;
    const blocos = await this.db.getAll<BlocoRow>(
      `SELECT id, nome, ordem, objetivo, semanas, regra FROM plano_blocos
       WHERE plano_id = ? AND deleted_at IS NULL ORDER BY ordem, id`,
      [plano.id],
    );
    return {
      id: plano.id,
      nome: plano.nome,
      dataInicio: plano.data_inicio,
      blocoAplicadoId: plano.bloco_aplicado_id,
      blocos: blocos.map((b): BlocoPlano => ({
        id: b.id, nome: b.nome, ordem: b.ordem, objetivo: b.objetivo as ObjetivoBloco,
        semanas: b.semanas, regra: b.regra as RegraProgressao,
      })),
    };
  }

  async getSemanaDoBloco(blocoId: string): Promise<PlanoSemanal> {
    const aplicado = await this.db.getFirst<{ id: string }>(
      'SELECT id FROM planos WHERE bloco_aplicado_id = ? AND ativo = 1 AND deleted_at IS NULL', [blocoId],
    );
    const rows = aplicado
      ? await this.db.getAll<DiaRow>('SELECT dia_semana, treino_id FROM plano_semanal')
      : await this.db.getAll<DiaRow>('SELECT dia_semana, treino_id FROM plano_bloco_dias WHERE bloco_id = ?', [blocoId]);
    return paraSemana(rows);
  }

  async aplicarBloco(blocoId: string): Promise<boolean> {
    return this.db.withTransaction(async () => {
      const plano = await this.db.getFirst<{ id: string; bloco_aplicado_id: string | null }>(
        `SELECT p.id, p.bloco_aplicado_id FROM planos p
         JOIN plano_blocos b ON b.plano_id = p.id AND b.deleted_at IS NULL
         WHERE b.id = ? AND p.ativo = 1 AND p.deleted_at IS NULL`,
        [blocoId],
      );
      if (!plano || plano.bloco_aplicado_id === blocoId) return false;

      if (plano.bloco_aplicado_id) {
        await this.db.run(
          `INSERT INTO plano_bloco_dias (bloco_id, dia_semana, treino_id)
           SELECT ?, dia_semana, treino_id FROM plano_semanal WHERE true
           ON CONFLICT (bloco_id, dia_semana) DO UPDATE SET treino_id = excluded.treino_id`,
          [plano.bloco_aplicado_id],
        );
      }
      // Dia sem linha no bloco que entra é descanso; treino apagado ou arquivado não volta.
      await this.db.run(
        `UPDATE plano_semanal SET treino_id = (
           SELECT d.treino_id FROM plano_bloco_dias d
           JOIN treinos t ON t.id = d.treino_id AND t.deleted_at IS NULL AND t.arquivado = 0
           WHERE d.bloco_id = ? AND d.dia_semana = plano_semanal.dia_semana)`,
        [blocoId],
      );
      await this.db.run(
        'UPDATE planos SET bloco_aplicado_id = ?, updated_at = ?, dirty = 1 WHERE id = ?',
        [blocoId, this.agora(), plano.id],
      );
      return true;
    });
  }
}
