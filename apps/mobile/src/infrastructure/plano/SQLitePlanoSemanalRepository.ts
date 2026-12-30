import type { DiaPlanoAplicado } from '@academia/contracts';

import type { DiaSemana } from '../../domain/plano/entities/DiaSemana';
import { DIAS_SEMANA } from '../../domain/plano/entities/DiaSemana';
import { type DiaPlanejadoConectado, DiaPlanejadoIndisponivelError, type DiasConectados, type PlanoSemanal, type PlanoSemanalRepository } from '../../domain/plano/repositories/PlanoSemanalRepository';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

const fichaDisponivel = `estado_rev < ? OR
  (estado_rev = ? AND retirada = 0 AND COALESCE(json_extract(ficha, '$.arquivada'), 0) = 0)`;
const diaPendente = `SELECT 1 FROM dias_plano_conectado_estado
  WHERE conta_id = ? AND dia_semana = ? AND aguardando_substituicao IS NOT NULL`;

export class SQLitePlanoSemanalRepository implements PlanoSemanalRepository {
  private readonly ouvintes = new Set<() => void>();

  constructor(private readonly db: SQLiteDatabaseClient, private readonly contaAtual: () => string | null = () => null) {}

  async getPlano(): Promise<PlanoSemanal> {
    const rows = await this.db.getAll<{ dia_semana: string; treino_id: string | null }>(
      'SELECT dia_semana, treino_id FROM plano_semanal'
    );

    const plano = Object.fromEntries(DIAS_SEMANA.map((d) => [d, null])) as PlanoSemanal;
    for (const row of rows) {
      const dia = row.dia_semana as DiaSemana;
      if (DIAS_SEMANA.includes(dia)) {
        plano[dia] = row.treino_id ?? null;
      }
    }
    return plano;
  }

  async setDia(dia: DiaSemana, treinoId: string | null): Promise<void> {
    const contaId = this.contaAtual();
    if (!contaId) return this.salvarTreino(dia, treinoId);
    return this.db.withTransaction(async () => {
      await this.salvarTreino(dia, treinoId);
      await this.db.run('DELETE FROM dias_plano_conectado WHERE conta_id = ? AND dia_semana = ?', [contaId, dia]);
    });
  }

  async getDiasConectados(): Promise<DiasConectados> {
    const contaId = this.contaAtual();
    if (!contaId) return {};
    const dias = await this.db.getAll<DiaPlanejadoConectado>(`SELECT dia_semana AS dia, prescricao_id AS prescricaoId,
      nome, aguardando_substituicao AS aguardandoSubstituicao FROM dias_plano_conectado_estado WHERE conta_id = ?`, [contaId]);
    if (this.contaAtual() !== contaId) return {};
    return Object.fromEntries(dias.map(({ dia, prescricaoId, nome, aguardandoSubstituicao }) => [dia,
      { dia, prescricaoId, nome, ...(aguardandoSubstituicao ? { aguardandoSubstituicao } : {}) },
    ]));
  }

  async aplicarDia(contaId: string, dia: DiaPlanoAplicado, exigirFichaLocal = false) {
    const alteradas = dia.substituiPrescricaoId ? await this.substituirDia(contaId, dia, exigirFichaLocal) :
      await this.aplicarProposta(contaId, dia);
    if (!alteradas) throw new DiaPlanejadoIndisponivelError();
    this.notificar(contaId);
  }

  async substituirPorTreinoLocal(dia: DiaSemana, originalId: string, treinoId: string) {
    const contaId = this.contaAtual();
    if (!contaId) throw new DiaPlanejadoIndisponivelError();
    await this.db.withTransaction(async () => {
      const removidos = await this.db.runWithChanges(`DELETE FROM dias_plano_conectado
        WHERE conta_id = ? AND dia_semana = ? AND prescricao_id = ? AND EXISTS (${diaPendente})
        AND EXISTS (SELECT 1 FROM treinos WHERE id = ? AND arquivado = 0 AND deleted_at IS NULL)`,
      [contaId, dia, originalId, contaId, dia, treinoId]);
      if (!removidos) throw new DiaPlanejadoIndisponivelError();
      await this.salvarTreino(dia, treinoId);
    });
    this.notificar(contaId);
  }

  private notificar(contaId: string) {
    if (this.contaAtual() === contaId) for (const ouvinte of this.ouvintes) ouvinte();
  }

  private aplicarProposta(contaId: string, { dia, prescricaoId, nome, estadoRev = 0 }: DiaPlanoAplicado) {
    return this.db.runWithChanges(`INSERT INTO dias_plano_conectado (conta_id, dia_semana, prescricao_id, nome, estado_rev_aplicado)
      SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM fichas_recebidas_locais WHERE conta_id = ? AND id = ? AND NOT (${fichaDisponivel}))
      ON CONFLICT (conta_id, dia_semana) DO UPDATE SET prescricao_id = excluded.prescricao_id,
        nome = excluded.nome, estado_rev_aplicado = excluded.estado_rev_aplicado
      WHERE NOT EXISTS (SELECT 1 FROM dias_plano_conectado_estado
        WHERE conta_id = excluded.conta_id AND dia_semana = excluded.dia_semana AND aguardando_substituicao IS NOT NULL)`,
    [contaId, dia, prescricaoId, nome, estadoRev, contaId, prescricaoId, estadoRev, estadoRev]);
  }

  private substituirDia(contaId: string, dados: DiaPlanoAplicado, exigirFichaLocal: boolean) {
    const { dia, prescricaoId, nome, estadoRev = 0, substituiPrescricaoId } = dados;
    if (!substituiPrescricaoId || prescricaoId === substituiPrescricaoId) return 0;
    return this.db.runWithChanges(`UPDATE dias_plano_conectado SET prescricao_id = ?, nome = ?, estado_rev_aplicado = ?
      WHERE conta_id = ? AND dia_semana = ? AND prescricao_id = ?
      AND EXISTS (${diaPendente})
      AND (? IS NULL OR COALESCE((SELECT ${fichaDisponivel} FROM fichas_recebidas_locais WHERE conta_id = ? AND id = ?), ?) = 1)`,
    [prescricaoId, nome, estadoRev, contaId, dia, substituiPrescricaoId, contaId, dia,
      prescricaoId, estadoRev, estadoRev, contaId, prescricaoId, Number(!exigirFichaLocal)]);
  }

  acompanharAplicacoes(ouvinte: () => void) {
    this.ouvintes.add(ouvinte);
    return () => { this.ouvintes.delete(ouvinte); };
  }

  private salvarTreino(dia: DiaSemana, treinoId: string | null) {
    return this.db.run('INSERT OR REPLACE INTO plano_semanal (dia_semana, treino_id) VALUES (?, ?)', [dia, treinoId]);
  }

  async clearTreino(treinoId: string): Promise<void> {
    await this.db.run('UPDATE plano_semanal SET treino_id = NULL WHERE treino_id = ?', [treinoId]);
    // A semana modelo dos blocos que não estão em uso também deixa de apontar para ele.
    await this.db.run('UPDATE plano_bloco_dias SET treino_id = NULL WHERE treino_id = ?', [treinoId]);
  }
}
