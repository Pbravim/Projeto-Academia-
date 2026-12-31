import type { PlanoPrescritoRecebido } from '@academia/contracts';

import type { DiaSemana } from '../../domain/plano/entities/DiaSemana';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { esvaziarSemanaEmUso, guardarSemanaEmUso, PLANO_ATIVO, type PlanoEmUso } from './semanaEmUso';

/** `versao: null` = o plano chegou pela conta (outro aparelho), sem a origem nem as fichas de cada dia. */
export interface PlanoDoPersonalLocal { planoId: string; prescritoId: string; versao: number | null; ativo: boolean }
export interface PlanoGuardado { id: string; nome: string; doPersonal: string | null }

const PREFIXO = 'prescrito:';
const prefixoDaConta = (contaId: string) => `${PREFIXO}${contaId}:`;
/**
 * O plano local de um plano publicado tem sempre o mesmo id, em qualquer aparelho da conta: assim
 * o plano que chega pela sincronização é reconhecido, em vez de virar um segundo plano.
 */
export const idDoPlanoLocal = (contaId: string, prescritoId: string) => `${prefixoDaConta(contaId)}${prescritoId}`;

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
    private readonly novoId: () => string = () => `bloco-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
  ) {}

  /** Os planos do personal que esta conta tem no aparelho, em uso ou guardados. */
  async doPersonal(contaId: string): Promise<PlanoDoPersonalLocal[]> {
    const prefixo = prefixoDaConta(contaId);
    const planos = await this.db.getAll<{ id: string; ativo: number; prescrito_versao: number | null }>(
      'SELECT id, ativo, prescrito_versao FROM planos WHERE deleted_at IS NULL AND substr(id, 1, ?) = ?', [prefixo.length, prefixo],
    );
    return planos.map((p) => ({ planoId: p.id, prescritoId: p.id.slice(prefixo.length), versao: p.prescrito_versao, ativo: p.ativo === 1 }));
  }

  /** Planos que saíram de uso e continuam no aparelho (menos os do personal de outra conta), do mais recente para o mais antigo. */
  async guardados(contaId: string): Promise<PlanoGuardado[]> {
    const prefixo = prefixoDaConta(contaId);
    return this.db.getAll<PlanoGuardado>(
      `SELECT id, nome, prescrito_por AS doPersonal FROM planos
       WHERE ativo = 0 AND deleted_at IS NULL AND (substr(id, 1, ?) <> ? OR substr(id, 1, ?) = ?) ORDER BY updated_at DESC, id`,
      [PREFIXO.length, PREFIXO, prefixo.length, prefixo],
    );
  }

  /** Dias em que o bloco (fora de uso) tem ficha do personal guardada para esta conta. */
  async diasComFicha(contaId: string, blocoId: string): Promise<DiaSemana[]> {
    return (await this.db.getAll<{ dia_semana: DiaSemana }>(
      'SELECT dia_semana FROM plano_bloco_dias_conectados WHERE bloco_id = ? AND conta_id = ?', [blocoId, contaId],
    )).map((linha) => linha.dia_semana);
  }

  /**
   * Passa a usar o plano publicado. Se ele já está no aparelho, a estrutura é trocada no lugar:
   * em uso, é uma atualização e a data de início fica; guardado, volta a ser usado a partir de
   * `dataInicio`. Senão nasce um plano novo. O plano que estava em uso fica guardado.
   * Dia com ficha indisponível vira descanso.
   */
  async adotar(contaId: string, plano: PlanoPrescritoRecebido, dataInicio: string): Promise<void> {
    await this.db.withTransaction(async () => {
      const agora = this.agora();
      const planoId = idDoPlanoLocal(contaId, plano.id);
      const atual = await this.db.getFirst<PlanoEmUso>(PLANO_ATIVO);
      const existente = await this.db.getFirst<{ ativo: number; deleted_at: string | null }>('SELECT ativo, deleted_at FROM planos WHERE id = ?', [planoId]);
      if (atual && atual.id !== planoId) await this.tirarDeUso(atual, contaId, agora);

      if (existente) {
        const blocos = '(SELECT id FROM plano_blocos WHERE plano_id = ?)';
        await this.db.run(`DELETE FROM plano_bloco_dias WHERE bloco_id IN ${blocos}`, [planoId]);
        await this.db.run(`DELETE FROM plano_bloco_dias_conectados WHERE bloco_id IN ${blocos}`, [planoId]);
        await this.db.run(
          'UPDATE plano_blocos SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE plano_id = ? AND deleted_at IS NULL', [agora, agora, planoId]);
        const emUso = existente.ativo === 1 && !existente.deleted_at;
        await this.db.run(
          `UPDATE planos SET nome = ?, data_inicio = CASE WHEN ? THEN data_inicio ELSE ? END, ativo = 1, bloco_aplicado_id = NULL, deleted_at = NULL,
             prescrito_id = ?, prescrito_versao = ?, prescrito_por = ?, prescrito_conta_id = ?, updated_at = ?, dirty = 1 WHERE id = ?`,
          [plano.nome, emUso ? 1 : 0, dataInicio, plano.id, plano.versao, plano.nomePersonal, contaId, agora, planoId]);
      } else {
        await this.db.run(
          `INSERT INTO planos (id, nome, data_inicio, ativo, bloco_aplicado_id, created_at, updated_at, prescrito_id, prescrito_versao, prescrito_por, prescrito_conta_id)
           VALUES (?, ?, ?, 1, NULL, ?, ?, ?, ?, ?, ?)`,
          [planoId, plano.nome, dataInicio, agora, agora, plano.id, plano.versao, plano.nomePersonal, contaId]);
      }

      for (const [indice, bloco] of plano.blocos.entries()) {
        const blocoId = this.novoId();
        await this.db.run(
          `INSERT INTO plano_blocos (id, plano_id, ordem, nome, objetivo, semanas, regra, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [blocoId, planoId, indice + 1, bloco.nome, bloco.objetivo, bloco.semanas, bloco.regra, agora]);
        for (const dia of bloco.dias) {
          if (!dia.prescricaoId || dia.indisponivel) continue;
          await this.db.run(
            `INSERT INTO plano_bloco_dias_conectados (bloco_id, conta_id, dia_semana, prescricao_id, nome, estado_rev) VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT (bloco_id, conta_id, dia_semana) DO NOTHING`,
            [blocoId, contaId, dia.dia, dia.prescricaoId, dia.nome ?? '', dia.estadoRev ?? 0]);
        }
      }
      await esvaziarSemanaEmUso(this.db);
    });
  }

  /** Volta a usar um plano guardado; o que estava em uso passa a ficar guardado. `false` se ele não está guardado para esta conta. */
  async voltarPara(contaId: string, planoId: string): Promise<boolean> {
    return this.db.withTransaction(async () => {
      if (!(await this.guardados(contaId)).some((plano) => plano.id === planoId)) return false;
      const agora = this.agora();
      const atual = await this.db.getFirst<PlanoEmUso>(PLANO_ATIVO);
      if (atual) await this.tirarDeUso(atual, contaId, agora);
      await this.db.run('UPDATE planos SET ativo = 1, bloco_aplicado_id = NULL, updated_at = ?, dirty = 1 WHERE id = ?', [agora, planoId]);
      await esvaziarSemanaEmUso(this.db);
      return true;
    });
  }

  /** Guarda o plano sem perder nada. Plano do personal de outra conta não é marcado para subir: não é desta conta. */
  private async tirarDeUso(plano: PlanoEmUso, contaId: string, agora: string): Promise<void> {
    const daConta = !plano.id.startsWith(PREFIXO) || plano.id.startsWith(prefixoDaConta(contaId));
    await guardarSemanaEmUso(this.db, plano, agora, daConta);
    await this.db.run(
      'UPDATE planos SET ativo = 0, bloco_aplicado_id = NULL, updated_at = ?, dirty = CASE WHEN ? THEN 1 ELSE dirty END WHERE id = ?',
      [agora, daConta ? 1 : 0, plano.id]);
  }
}
