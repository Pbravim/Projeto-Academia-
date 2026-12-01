import type { DiaPlanoConectado } from '@academia/contracts';

import type { DiaSemana } from '../../domain/plano/entities/DiaSemana';
import { DIAS_SEMANA } from '../../domain/plano/entities/DiaSemana';
import type { DiasConectados, PlanoSemanal, PlanoSemanalRepository } from '../../domain/plano/repositories/PlanoSemanalRepository';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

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
    const dias = await this.db.getAll<DiaPlanoConectado>(`SELECT dia_semana AS dia, prescricao_id AS prescricaoId,
      nome FROM dias_plano_conectado WHERE conta_id = ?`, [contaId]);
    return this.contaAtual() === contaId ? Object.fromEntries(dias.map((item) => [item.dia, item])) : {};
  }

  async aplicarDia(contaId: string, dia: DiaPlanoConectado) {
    await this.db.run(`INSERT INTO dias_plano_conectado (conta_id, dia_semana, prescricao_id, nome) VALUES (?, ?, ?, ?)
      ON CONFLICT (conta_id, dia_semana) DO UPDATE SET prescricao_id = excluded.prescricao_id, nome = excluded.nome`,
      [contaId, dia.dia, dia.prescricaoId, dia.nome]);
    if (this.contaAtual() === contaId) for (const ouvinte of this.ouvintes) ouvinte();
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
  }
}
