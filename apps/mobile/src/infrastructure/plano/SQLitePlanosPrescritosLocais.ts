import type { PlanoPrescritoRecebido } from '@academia/contracts';

import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { guardarDiasConectados } from './SQLitePlanoRepository';

export interface PlanoDoPersonalEmUso { planoId: string; prescritoId: string; versao: number }
export interface PlanoGuardado { id: string; nome: string; doPersonal: string | null }

interface PlanoAtivo { id: string; bloco_aplicado_id: string | null; prescrito_id: string | null; prescrito_conta_id: string | null }

/**
 * O plano em blocos do personal dentro do "Meu plano" do aluno (P3). Usar um plano publicado
 * cria um plano local igual a qualquer outro, marcado com a origem; o plano que estava em uso
 * fica guardado (inativo) e pode voltar. Nada aqui escolhe o bloco do dia: depois de qualquer
 * troca o plano fica sem bloco aplicado, e quem chama roda `AplicarBlocoDoDiaUseCase`.
 */
export class SQLitePlanosPrescritosLocais {
  constructor(
    private readonly db: SQLiteDatabaseClient,
    private readonly agora: () => string = () => new Date().toISOString(),
    private readonly novoId: (prefixo: string) => string = (prefixo) => `${prefixo}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
  ) {}

  /** O plano do personal que esta conta está usando agora, se o plano ativo veio de um. */
  async emUso(contaId: string): Promise<PlanoDoPersonalEmUso | null> {
    const plano = await this.db.getFirst<{ id: string; prescrito_id: string; prescrito_versao: number | null }>(
      `SELECT id, prescrito_id, prescrito_versao FROM planos
       WHERE ativo = 1 AND deleted_at IS NULL AND prescrito_id IS NOT NULL AND prescrito_conta_id = ? ORDER BY created_at LIMIT 1`,
      [contaId],
    );
    return plano ? { planoId: plano.id, prescritoId: plano.prescrito_id, versao: plano.prescrito_versao ?? 0 } : null;
  }

  /** Planos que saíram de uso e continuam no aparelho, do mais recente para o mais antigo. */
  async guardados(): Promise<PlanoGuardado[]> {
    return this.db.getAll<PlanoGuardado>(
      `SELECT id, nome, prescrito_por AS doPersonal FROM planos WHERE ativo = 0 AND deleted_at IS NULL ORDER BY updated_at DESC, id`,
    );
  }

  /**
   * Passa a usar o plano publicado. Se o plano ativo já veio deste mesmo plano, é uma atualização:
   * a estrutura é trocada no lugar e a data de início fica. Senão, o plano ativo é guardado e
   * nasce um plano novo, que começa em `dataInicio`. Dia com ficha indisponível vira descanso.
   */
  async adotar(contaId: string, plano: PlanoPrescritoRecebido, dataInicio: string): Promise<void> {
    await this.db.withTransaction(async () => {
      const agora = this.agora();
      const atual = await this.ativo();
      let planoId: string;
      if (atual && atual.prescrito_id === plano.id && atual.prescrito_conta_id === contaId) {
        planoId = atual.id;
        await this.db.run(
          `DELETE FROM plano_bloco_dias WHERE bloco_id IN (SELECT id FROM plano_blocos WHERE plano_id = ?)`, [planoId]);
        await this.db.run(
          `DELETE FROM plano_bloco_dias_conectados WHERE bloco_id IN (SELECT id FROM plano_blocos WHERE plano_id = ?)`, [planoId]);
        await this.db.run(
          'UPDATE plano_blocos SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE plano_id = ? AND deleted_at IS NULL', [agora, agora, planoId]);
        await this.db.run(
          `UPDATE planos SET nome = ?, prescrito_versao = ?, prescrito_por = ?, bloco_aplicado_id = NULL, updated_at = ?, dirty = 1 WHERE id = ?`,
          [plano.nome, plano.versao, plano.nomePersonal, agora, planoId]);
      } else {
        if (atual) await this.guardar(atual, contaId, agora);
        planoId = this.novoId('plano');
        await this.db.run(
          `INSERT INTO planos (id, nome, data_inicio, ativo, bloco_aplicado_id, created_at, updated_at, prescrito_id, prescrito_versao, prescrito_por, prescrito_conta_id)
           VALUES (?, ?, ?, 1, NULL, ?, ?, ?, ?, ?, ?)`,
          [planoId, plano.nome, dataInicio, agora, agora, plano.id, plano.versao, plano.nomePersonal, contaId]);
      }

      for (const [indice, bloco] of plano.blocos.entries()) {
        const blocoId = this.novoId('bloco');
        await this.db.run(
          `INSERT INTO plano_blocos (id, plano_id, ordem, nome, objetivo, semanas, regra, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [blocoId, planoId, indice + 1, bloco.nome, bloco.objetivo, bloco.semanas, bloco.regra, agora]);
        for (const dia of bloco.dias) {
          if (!dia.prescricaoId || dia.indisponivel) continue;
          await this.db.run(
            `INSERT INTO plano_bloco_dias_conectados (bloco_id, dia_semana, conta_id, prescricao_id, nome, estado_rev) VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT (bloco_id, dia_semana) DO NOTHING`,
            [blocoId, dia.dia, contaId, dia.prescricaoId, dia.nome ?? '', dia.estadoRev ?? 0]);
        }
      }
      await this.esvaziarSemanaEmUso(contaId);
    });
  }

  /** Volta a usar um plano guardado; o que estava em uso passa a ficar guardado. `false` se ele não existe mais. */
  async voltarPara(contaId: string, planoId: string): Promise<boolean> {
    return this.db.withTransaction(async () => {
      const alvo = await this.db.getFirst<{ id: string }>('SELECT id FROM planos WHERE id = ? AND ativo = 0 AND deleted_at IS NULL', [planoId]);
      if (!alvo) return false;
      const agora = this.agora();
      const atual = await this.ativo();
      if (atual) await this.guardar(atual, contaId, agora);
      await this.db.run('UPDATE planos SET ativo = 1, bloco_aplicado_id = NULL, updated_at = ?, dirty = 1 WHERE id = ?', [agora, planoId]);
      await this.esvaziarSemanaEmUso(contaId);
      return true;
    });
  }

  private ativo() {
    return this.db.getFirst<PlanoAtivo>(
      `SELECT id, bloco_aplicado_id, prescrito_id, prescrito_conta_id FROM planos WHERE ativo = 1 AND deleted_at IS NULL ORDER BY created_at LIMIT 1`,
    );
  }

  /** Tira o plano de uso sem perder nada: a semana em uso e as fichas do personal dela voltam para o bloco aplicado. */
  private async guardar(plano: PlanoAtivo, contaId: string, agora: string): Promise<void> {
    if (plano.bloco_aplicado_id) {
      await this.db.run(
        `INSERT INTO plano_bloco_dias (bloco_id, dia_semana, treino_id)
         SELECT ?, dia_semana, treino_id FROM plano_semanal WHERE true
         ON CONFLICT (bloco_id, dia_semana) DO UPDATE SET treino_id = excluded.treino_id`,
        [plano.bloco_aplicado_id],
      );
      await guardarDiasConectados(this.db, plano.bloco_aplicado_id, contaId);
      await this.db.run('UPDATE plano_blocos SET updated_at = ?, dirty = 1 WHERE id = ?', [agora, plano.bloco_aplicado_id]);
    }
    await this.db.run('UPDATE planos SET ativo = 0, bloco_aplicado_id = NULL, updated_at = ?, dirty = 1 WHERE id = ?', [agora, plano.id]);
  }

  private async esvaziarSemanaEmUso(contaId: string): Promise<void> {
    await this.db.run('UPDATE plano_semanal SET treino_id = NULL');
    await this.db.run('DELETE FROM dias_plano_conectado WHERE conta_id = ?', [contaId]);
  }
}
