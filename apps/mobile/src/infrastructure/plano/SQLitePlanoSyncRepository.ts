import type { PlanoBlocoSyncRow, PlanoSemanaSync, PlanoSyncRow } from '@academia/contracts';

import { DIAS_SEMANA } from '../../domain/plano/entities/DiaSemana';
import { historicoEnviavel, lerHistorico } from '../../domain/plano/historicoDoInicio';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { esvaziarSemanaEmUso, guardarSemanaEmUso, PLANO_ATIVO, planoDeOutraConta, type PlanoEmUso } from './semanaEmUso';

interface PlanoRow {
  id: string; nome: string; data_inicio: string | null; historico_inicio: string | null; ativo: number;
  created_at: string; updated_at: string; deleted_at: string | null;
}
interface BlocoRow {
  id: string; plano_id: string; ordem: number; nome: string; objetivo: string; semanas: number | null;
  regra: string; regra_params: string | null; updated_at: string; deleted_at: string | null; aplicado: number;
}

// Treino que não existe (mais) neste aparelho vira descanso, em vez de quebrar a chave estrangeira.
const TREINO_VIVO = '(SELECT id FROM treinos WHERE id = ? AND deleted_at IS NULL)';

function semanaVazia(): PlanoSemanaSync {
  return { seg: null, ter: null, qua: null, qui: null, sex: null, sab: null, dom: null };
}

/**
 * Ida e volta do plano em blocos no sync. No fio, cada bloco leva a sua semana
 * inteira; no aparelho, a semana do bloco em uso mora em `plano_semanal` e a
 * dos demais em `plano_bloco_dias` (ver `SQLitePlanoRepository`). Qual bloco
 * está em uso é assunto de cada aparelho e não é sincronizado.
 */
export class SQLitePlanoSyncRepository {
  constructor(
    private readonly db: SQLiteDatabaseClient,
    private readonly agora: () => string = () => new Date().toISOString(),
    private readonly contaAtual: () => string | null = () => null,
  ) {}

  async getDirty(): Promise<{ planos: PlanoSyncRow[]; planoBlocos: PlanoBlocoSyncRow[] }> {
    const blocos = await this.db.getAll<BlocoRow>(
      `SELECT b.id, b.plano_id, b.ordem, b.nome, b.objetivo, b.semanas, b.regra, b.regra_params, b.updated_at, b.deleted_at,
              (p.bloco_aplicado_id IS NOT NULL AND p.bloco_aplicado_id = b.id) AS aplicado
       FROM plano_blocos b JOIN planos p ON p.id = b.plano_id WHERE b.dirty = 1 ORDER BY b.plano_id, b.ordem, b.id`,
    );
    // O plano acompanha qualquer bloco que sobe: a conta não aceita bloco sem o plano dele.
    const planos = await this.db.getAll<PlanoRow>(
      `SELECT * FROM planos p
       WHERE p.dirty = 1 OR EXISTS (SELECT 1 FROM plano_blocos b WHERE b.plano_id = p.id AND b.dirty = 1) ORDER BY p.id`,
    );

    // Plano do personal de outra conta deste aparelho não sobe para a conta atual.
    const conta = this.contaAtual();
    const planoBlocos: PlanoBlocoSyncRow[] = [];
    for (const b of blocos) {
      if (planoDeOutraConta(b.plano_id, conta)) continue;
      planoBlocos.push({
        id: b.id, planoId: b.plano_id, ordem: b.ordem, nome: b.nome, objetivo: b.objetivo, semanas: b.semanas,
        regra: b.regra, regraParams: b.regra_params, semana: await this.semanaDoBloco(b.id, b.aplicado === 1),
        updatedAt: b.updated_at, deletedAt: b.deleted_at,
      });
    }
    return {
      planos: planos.filter((p) => !planoDeOutraConta(p.id, conta)).map((p) => ({
        id: p.id, nome: p.nome, dataInicio: p.data_inicio, ativo: p.ativo === 1,
        createdAt: p.created_at, updatedAt: p.updated_at, deletedAt: p.deleted_at,
        // Só vai quando há o que dizer: servidor sem o campo recusa o plano.
        ...(p.historico_inicio == null ? {} : { historicoDoInicio: historicoEnviavel(lerHistorico(p.historico_inicio)) }),
      })),
      planoBlocos,
    };
  }

  /** Plano antes dos blocos. Chamar dentro da transação do sync, depois dos treinos. */
  async applyServerRows(planos: PlanoSyncRow[], planoBlocos: PlanoBlocoSyncRow[]): Promise<void> {
    const emUso = await this.db.getFirst<PlanoEmUso>(PLANO_ATIVO);
    for (const p of planos) {
      await this.db.run(
        // Linha local com mudança ainda não enviada e mais nova que a do servidor fica como está.
        `INSERT INTO planos (id, nome, data_inicio, historico_inicio, ativo, bloco_aplicado_id, created_at, updated_at, deleted_at, dirty, server_rev)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, 0, 1)
         ON CONFLICT (id) DO UPDATE SET
           nome = excluded.nome, data_inicio = excluded.data_inicio, ativo = excluded.ativo,
           historico_inicio = COALESCE(excluded.historico_inicio, planos.historico_inicio),
           updated_at = excluded.updated_at, deleted_at = excluded.deleted_at, dirty = 0, server_rev = 1
         WHERE planos.dirty = 0 OR excluded.updated_at >= planos.updated_at`,
        [p.id, p.nome, p.dataInicio, p.historicoDoInicio ? JSON.stringify(p.historicoDoInicio) : null, p.ativo ? 1 : 0, p.createdAt, p.updatedAt, p.deletedAt],
      );
    }
    // Antes dos blocos: a semana de cada um vai para o lugar certo conforme o plano que ficou em uso.
    if (planos.length) await this.manterUmPlanoEmUso(emUso);

    for (const b of planoBlocos) {
      const temPlano = await this.db.getFirst<{ id: string }>('SELECT id FROM planos WHERE id = ?', [b.planoId]);
      if (!temPlano) continue;
      const mudou = await this.db.runWithChanges(
        `INSERT INTO plano_blocos (id, plano_id, ordem, nome, objetivo, semanas, regra, regra_params, updated_at, deleted_at, dirty, server_rev)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1)
         ON CONFLICT (id) DO UPDATE SET
           plano_id = excluded.plano_id, ordem = excluded.ordem, nome = excluded.nome, objetivo = excluded.objetivo,
           semanas = excluded.semanas, regra = excluded.regra, regra_params = excluded.regra_params,
           updated_at = excluded.updated_at, deleted_at = excluded.deleted_at, dirty = 0, server_rev = 1
         WHERE plano_blocos.dirty = 0 OR excluded.updated_at >= plano_blocos.updated_at`,
        [b.id, b.planoId, b.ordem, b.nome, b.objetivo, b.semanas, b.regra, b.regraParams, b.updatedAt, b.deletedAt],
      );
      // A semana só entra junto com o bloco: se a edição local venceu, a semana local também fica.
      if (mudou > 0 && !b.deletedAt) await this.gravarSemana(b);
    }
  }

  /**
   * O aparelho usa um plano só, e a conta pode trazer outro como ativo (plano trocado noutro
   * aparelho). Vale o ativo alterado por último — a mesma escolha em todos os aparelhos da conta,
   * para que eles cheguem ao mesmo plano. Se o plano em uso aqui perde, a semana em uso é guardada
   * nele em vez de ser sobrescrita; se a conta não deixa nenhum ativo, ele continua em uso.
   * Plano do personal de outra conta do aparelho cede a vez a qualquer ativo que chegue.
   */
  private async manterUmPlanoEmUso(emUso: PlanoEmUso | null): Promise<void> {
    const conta = this.contaAtual();
    const ativos = await this.db.getAll<{ id: string }>(
      'SELECT id FROM planos WHERE ativo = 1 AND deleted_at IS NULL ORDER BY updated_at DESC, id DESC');
    const agora = this.agora();
    if (!ativos.length) {
      if (emUso) await this.db.run('UPDATE planos SET ativo = 1, updated_at = ?, dirty = 1 WHERE id = ? AND deleted_at IS NULL', [agora, emUso.id]);
      return;
    }
    const fica = ativos.find((plano) => !planoDeOutraConta(plano.id, conta)) ?? ativos[0];
    for (const plano of ativos) {
      if (plano.id === fica.id) continue;
      await this.db.run(
        'UPDATE planos SET ativo = 0, updated_at = ?, dirty = CASE WHEN ? THEN dirty ELSE 1 END WHERE id = ?',
        [agora, planoDeOutraConta(plano.id, conta) ? 1 : 0, plano.id]);
    }
    if (!emUso || fica.id === emUso.id) return;
    // Mudar a semana de lugar não é edição: o bloco não é marcado, e o que a conta trouxer para ele vale.
    await guardarSemanaEmUso(this.db, emUso, agora, false);
    await this.db.run('UPDATE planos SET bloco_aplicado_id = NULL WHERE id IN (?, ?)', [emUso.id, fica.id]);
    await esvaziarSemanaEmUso(this.db);
  }

  /** Troca de conta: o que estava por subir era da conta anterior e não vai para a nova. */
  async descartarPendencias(): Promise<void> {
    await this.db.run('UPDATE planos SET dirty = 0');
    await this.db.run('UPDATE plano_blocos SET dirty = 0');
  }

  private async semanaDoBloco(blocoId: string, aplicado: boolean): Promise<PlanoSemanaSync> {
    const rows = aplicado
      ? await this.db.getAll<{ dia_semana: string; treino_id: string | null }>('SELECT dia_semana, treino_id FROM plano_semanal')
      : await this.db.getAll<{ dia_semana: string; treino_id: string | null }>(
        'SELECT dia_semana, treino_id FROM plano_bloco_dias WHERE bloco_id = ?', [blocoId]);
    const semana = semanaVazia();
    for (const row of rows) {
      if ((DIAS_SEMANA as readonly string[]).includes(row.dia_semana)) semana[row.dia_semana as keyof PlanoSemanaSync] = row.treino_id ?? null;
    }
    return semana;
  }

  private async gravarSemana(bloco: PlanoBlocoSyncRow): Promise<void> {
    const aplicado = await this.db.getFirst<{ id: string }>(
      'SELECT id FROM planos WHERE bloco_aplicado_id = ? AND ativo = 1 AND deleted_at IS NULL', [bloco.id],
    );
    const dono = (await this.db.getFirst<{ prescrito_conta_id: string | null }>(
      'SELECT prescrito_conta_id FROM planos WHERE id = ?', [bloco.planoId]))?.prescrito_conta_id;
    for (const dia of DIAS_SEMANA) {
      const treinoId = bloco.semana?.[dia] ?? null;
      // Em plano do personal, o treino que o aluno pôs num dia (noutro aparelho) toma o lugar da ficha desse dia.
      if (dono && treinoId) {
        if (aplicado) await this.db.run('DELETE FROM dias_plano_conectado WHERE conta_id = ? AND dia_semana = ?', [dono, dia]);
        else await this.db.run('DELETE FROM plano_bloco_dias_conectados WHERE bloco_id = ? AND conta_id = ? AND dia_semana = ?', [bloco.id, dono, dia]);
      }
      if (aplicado) {
        await this.db.run(`INSERT OR REPLACE INTO plano_semanal (dia_semana, treino_id) VALUES (?, ${TREINO_VIVO})`, [dia, treinoId]);
      } else {
        await this.db.run(
          `INSERT INTO plano_bloco_dias (bloco_id, dia_semana, treino_id) VALUES (?, ?, ${TREINO_VIVO})
           ON CONFLICT (bloco_id, dia_semana) DO UPDATE SET treino_id = excluded.treino_id`,
          [bloco.id, dia, treinoId],
        );
      }
    }
  }
}
