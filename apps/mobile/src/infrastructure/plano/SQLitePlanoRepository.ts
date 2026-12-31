import { DIAS_SEMANA, type DiaSemana } from '../../domain/plano/entities/DiaSemana';
import { erroDaEstrutura, type EstruturaPlano, EstruturaPlanoInvalidaError } from '../../domain/plano/entities/EstruturaPlano';
import type { BlocoPlano, ObjetivoBloco, Plano, RegraProgressao } from '../../domain/plano/entities/Plano';
import { lerHistorico } from '../../domain/plano/historicoDoInicio';
import type { PlanoRepository } from '../../domain/plano/repositories/PlanoRepository';
import type { PlanoSemanal } from '../../domain/plano/repositories/PlanoSemanalRepository';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { trocarDiasConectados } from './semanaEmUso';

interface PlanoRow { id: string; nome: string; data_inicio: string | null; bloco_aplicado_id: string | null; historico_inicio: string | null }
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
    private readonly novoId: () => string = () => `bloco-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
  ) {}

  async getAtivo(): Promise<Plano | null> {
    const plano = await this.db.getFirst<PlanoRow>(
      `SELECT id, nome, data_inicio, bloco_aplicado_id, historico_inicio FROM planos
       WHERE ativo = 1 AND deleted_at IS NULL ORDER BY created_at, id LIMIT 1`,
    );
    if (!plano) return null;
    const blocos = await this.db.getAll<BlocoRow>(
      `SELECT id, nome, ordem, objetivo, semanas, regra FROM plano_blocos
       WHERE plano_id = ? AND deleted_at IS NULL ORDER BY ordem, id`,
      [plano.id],
    );
    const trechosAnteriores = lerHistorico(plano.historico_inicio);
    return {
      ...(trechosAnteriores.length ? { trechosAnteriores } : {}),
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
      const plano = await this.db.getFirst<{ id: string; bloco_aplicado_id: string | null; prescrito_conta_id: string | null }>(
        `SELECT p.id, p.bloco_aplicado_id, p.prescrito_conta_id FROM planos p
         JOIN plano_blocos b ON b.plano_id = p.id AND b.deleted_at IS NULL
         WHERE b.id = ? AND p.ativo = 1 AND p.deleted_at IS NULL`,
        [blocoId],
      );
      if (!plano || plano.bloco_aplicado_id === blocoId) return false;
      await trocarDiasConectados(this.db, plano, blocoId);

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
      // Qual bloco está em uso é assunto de cada aparelho: a troca não marca o plano como alterado,
      // para a virada automática de bloco não passar por cima de uma troca de plano feita noutro aparelho.
      await this.db.run('UPDATE planos SET bloco_aplicado_id = ? WHERE id = ?', [blocoId, plano.id]);
      return true;
    });
  }

  async salvarEstrutura(estrutura: EstruturaPlano): Promise<Plano> {
    const erro = erroDaEstrutura(estrutura);
    if (erro) throw new EstruturaPlanoInvalidaError(erro);

    await this.db.withTransaction(async () => {
      const plano = await this.db.getFirst<{ id: string; bloco_aplicado_id: string | null }>(
        'SELECT id, bloco_aplicado_id FROM planos WHERE ativo = 1 AND deleted_at IS NULL ORDER BY created_at LIMIT 1',
      );
      if (!plano) throw new EstruturaPlanoInvalidaError('sem-blocos');
      const agora = this.agora();
      const existentes = new Set((await this.db.getAll<{ id: string }>(
        'SELECT id FROM plano_blocos WHERE plano_id = ? AND deleted_at IS NULL', [plano.id],
      )).map((b) => b.id));

      const mantidos = new Set<string>();
      for (let i = 0; i < estrutura.blocos.length; i++) {
        const bloco = estrutura.blocos[i];
        const campos = [i + 1, bloco.nome.trim(), bloco.objetivo, bloco.semanas, bloco.regra, agora];
        if (bloco.id && existentes.has(bloco.id)) {
          mantidos.add(bloco.id);
          await this.db.run(
            `UPDATE plano_blocos SET ordem = ?, nome = ?, objetivo = ?, semanas = ?, regra = ?, updated_at = ?, dirty = 1
             WHERE id = ?`,
            [...campos, bloco.id],
          );
        } else {
          await this.db.run(
            `INSERT INTO plano_blocos (ordem, nome, objetivo, semanas, regra, updated_at, id, plano_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [...campos, this.novoId(), plano.id],
          );
        }
      }

      for (const id of existentes) {
        if (mantidos.has(id)) continue;
        await this.db.run('UPDATE plano_blocos SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?', [agora, agora, id]);
        await this.db.run('DELETE FROM plano_bloco_dias WHERE bloco_id = ?', [id]);
      }

      const aplicadoSaiu = plano.bloco_aplicado_id != null && !mantidos.has(plano.bloco_aplicado_id);
      await this.db.run(
        // Data de início trocada pelo aluno recomeça a contagem: os trechos anteriores deixam de valer.
        `UPDATE planos SET nome = ?, historico_inicio = CASE WHEN historico_inicio IS NOT NULL AND data_inicio IS NOT ? THEN '[]' ELSE historico_inicio END,
           data_inicio = ?, bloco_aplicado_id = ?, updated_at = ?, dirty = 1 WHERE id = ?`,
        [estrutura.nome.trim(), estrutura.dataInicio, estrutura.dataInicio, aplicadoSaiu ? null : plano.bloco_aplicado_id, agora, plano.id],
      );
    });

    const salvo = await this.getAtivo();
    if (!salvo) throw new EstruturaPlanoInvalidaError('sem-blocos');
    return salvo;
  }

  async setDiaDoBloco(blocoId: string, dia: DiaSemana, treinoId: string | null): Promise<boolean> {
    if (!DIAS_SEMANA.includes(dia)) return false;
    return this.db.withTransaction(async () => {
      const bloco = await this.db.getFirst<{ aplicado: number }>(
        `SELECT (p.bloco_aplicado_id = b.id) AS aplicado FROM plano_blocos b
         JOIN planos p ON p.id = b.plano_id AND p.ativo = 1 AND p.deleted_at IS NULL
         WHERE b.id = ? AND b.deleted_at IS NULL`,
        [blocoId],
      );
      if (!bloco || bloco.aplicado === 1) return false;
      await this.db.run(
        `INSERT INTO plano_bloco_dias (bloco_id, dia_semana, treino_id) VALUES (?, ?, ?)
         ON CONFLICT (bloco_id, dia_semana) DO UPDATE SET treino_id = excluded.treino_id`,
        [blocoId, dia, treinoId],
      );
      // Treino próprio escolhido para o dia toma o lugar da ficha do personal guardada para ele.
      if (treinoId) await this.db.run('DELETE FROM plano_bloco_dias_conectados WHERE bloco_id = ? AND dia_semana = ?', [blocoId, dia]);
      await this.db.run('UPDATE plano_blocos SET updated_at = ?, dirty = 1 WHERE id = ?', [this.agora(), blocoId]);
      return true;
    });
  }
}
