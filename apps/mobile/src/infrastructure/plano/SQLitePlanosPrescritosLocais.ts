import type { BlocoPrescritoRecebido, PlanoPrescritoRecebido } from '@academia/contracts';

import { DIAS_SEMANA, type DiaSemana } from '../../domain/plano/entities/DiaSemana';
import { dataLocalIso } from '../../domain/plano/entities/EstruturaPlano';
import { fecharTrecho, lerHistorico } from '../../domain/plano/historicoDoInicio';
import { inicioParaPosicao } from '../../domain/plano/posicaoDoAluno';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { esvaziarSemanaEmUso, guardarSemanaEmUso, PLANO_ATIVO, planoDeOutraConta, type PlanoEmUso, prefixoDaConta } from './semanaEmUso';

export interface PlanoDoPersonalLocal {
  planoId: string; prescritoId: string; ativo: boolean;
  /** Versão cujas fichas de cada dia estão neste aparelho; `null` se o plano só chegou pela conta. */
  versao: number | null;
  /** Versão dos blocos que o plano tem (a conta traz os blocos, não as fichas); `null` se nenhum bloco do personal restou. */
  versaoDosBlocos: number | null;
}
export interface PlanoGuardado { id: string; nome: string; doPersonal: string | null }

/**
 * O plano local de um plano publicado tem sempre o mesmo id, em qualquer aparelho da conta, e os
 * blocos dele também (por versão e ordem): assim o que chega pela sincronização é reconhecido,
 * em vez de virar um segundo plano ou de trocar os blocos de um aparelho pelos do outro.
 */
export const idDoPlanoLocal = (contaId: string, prescritoId: string) => `${prefixoDaConta(contaId)}${prescritoId}`;
const idDoBloco = (planoId: string, versao: number, ordem: number) => `${planoId}:v${versao}:${ordem}`;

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
  ) {}

  /** Os planos do personal que esta conta tem no aparelho, em uso ou guardados. */
  async doPersonal(contaId: string): Promise<PlanoDoPersonalLocal[]> {
    const prefixo = prefixoDaConta(contaId);
    const planos = await this.db.getAll<{ id: string; ativo: number; prescrito_versao: number | null }>(
      'SELECT id, ativo, prescrito_versao FROM planos WHERE deleted_at IS NULL AND substr(id, 1, ?) = ?', [prefixo.length, prefixo],
    );
    const locais: PlanoDoPersonalLocal[] = [];
    for (const p of planos) {
      locais.push({
        planoId: p.id, prescritoId: p.id.slice(prefixo.length), ativo: p.ativo === 1, versao: p.prescrito_versao,
        versaoDosBlocos: await this.versaoDosBlocos(p.id),
      });
    }
    return locais;
  }

  /**
   * A data de início que o plano em uso passa a ter se a versão `plano` for aplicada HOJE, pela
   * posição que o personal escolheu; `null` quando nada muda: o plano não está em uso nesta conta,
   * não começou, ou o aparelho já tem a versão em que a escolha foi feita (ou uma posterior).
   * É a mesma conta do anúncio ao aluno e de `adotar`.
   */
  async inicioAoAplicar(contaId: string, plano: PlanoPrescritoRecebido, hoje: Date): Promise<string | null> {
    const posicao = plano.posicaoDoAluno;
    const planoId = idDoPlanoLocal(contaId, plano.id);
    if (!posicao || (await this.db.getFirst<PlanoEmUso>(PLANO_ATIVO))?.id !== planoId) return null;
    const local = await this.db.getFirst<{ data_inicio: string | null; prescrito_versao: number | null }>(
      'SELECT data_inicio, prescrito_versao FROM planos WHERE id = ?', [planoId]);
    // Os blocos que vieram pela conta, de outro aparelho, também dizem que a versão já foi aplicada —
    // inclusive os apagados: o aluno pode ter trocado os do personal pelos dele depois de aplicar.
    const versaoNoAparelho = Math.max(local?.prescrito_versao ?? 0, await this.versaoDosBlocos(planoId, 'comApagados') ?? 0);
    if (versaoNoAparelho >= (posicao.desdeVersao ?? plano.versao)) return null;
    return inicioParaPosicao(plano.blocos, posicao, local?.data_inicio ?? null, hoje);
  }

  /** Maior versão do personal entre os blocos do plano; `null` se não há bloco dele (restante, ou nunca houve). */
  private async versaoDosBlocos(planoId: string, quais: 'vivos' | 'comApagados' = 'vivos'): Promise<number | null> {
    const blocos = await this.db.getAll<{ id: string }>(
      `SELECT id FROM plano_blocos WHERE plano_id = ?${quais === 'vivos' ? ' AND deleted_at IS NULL' : ''}`, [planoId]);
    const versoes = blocos.map((b) => (b.id.startsWith(`${planoId}:v`) ? Number.parseInt(b.id.slice(planoId.length + 2), 10) : NaN)).filter(Number.isFinite);
    return versoes.length ? Math.max(...versoes) : null;
  }

  /** Planos que saíram de uso e continuam no aparelho (menos os do personal de outra conta), do mais recente para o mais antigo. */
  async guardados(contaId: string): Promise<PlanoGuardado[]> {
    const planos = await this.db.getAll<PlanoGuardado>(
      'SELECT id, nome, prescrito_por AS doPersonal FROM planos WHERE ativo = 0 AND deleted_at IS NULL ORDER BY updated_at DESC, id');
    return planos.filter((plano) => !planoDeOutraConta(plano.id, contaId));
  }

  /** Dias em que o bloco (fora de uso) tem ficha do personal guardada para esta conta. */
  async diasComFicha(contaId: string, blocoId: string): Promise<DiaSemana[]> {
    return (await this.db.getAll<{ dia_semana: DiaSemana }>(
      'SELECT dia_semana FROM plano_bloco_dias_conectados WHERE bloco_id = ? AND conta_id = ?', [blocoId, contaId],
    )).map((linha) => linha.dia_semana);
  }

  /**
   * Passa a usar o plano publicado, com a estrutura e as fichas dele. Se ele já está no aparelho,
   * a estrutura é trocada no lugar: em uso, é uma atualização e a data de início fica; guardado,
   * volta a ser usado a partir de `dataInicio`. Senão nasce um plano novo. O plano que estava em
   * uso fica guardado. Dia com ficha indisponível vira descanso.
   *
   * Aplicar por cima do plano em uso pode mudar a data de início, para o aluno continuar onde o
   * personal escolheu (`inicioAoAplicar`): uma vez só.
   */
  async adotar(contaId: string, plano: PlanoPrescritoRecebido, dataInicio: string, hoje: Date = new Date(this.agora())): Promise<void> {
    await this.db.withTransaction(async () => {
      const agora = this.agora();
      const planoId = idDoPlanoLocal(contaId, plano.id);
      const atual = await this.db.getFirst<PlanoEmUso>(PLANO_ATIVO);
      const existente = await this.db.getFirst<{ ativo: number; deleted_at: string | null; data_inicio: string | null }>(
        'SELECT ativo, deleted_at, data_inicio FROM planos WHERE id = ?', [planoId]);
      if (atual && atual.id !== planoId) await this.tirarDeUso(atual, contaId, agora);

      if (existente) {
        // Lida antes de os blocos serem trocados: são eles que dizem que versão o aparelho tem.
        const continuar = await this.inicioAoAplicar(contaId, plano, hoje);
        // Também antes: o trecho vivido até aqui é guardado com os blocos e os dias que tinha.
        if (continuar) await this.guardarTrecho(planoId, contaId, atual?.bloco_aplicado_id ?? null, hoje);
        const blocos = '(SELECT id FROM plano_blocos WHERE plano_id = ?)';
        await this.db.run(`DELETE FROM plano_bloco_dias WHERE bloco_id IN ${blocos}`, [planoId]);
        await this.db.run(`DELETE FROM plano_bloco_dias_conectados WHERE bloco_id IN ${blocos}`, [planoId]);
        await this.db.run(
          'UPDATE plano_blocos SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE plano_id = ? AND deleted_at IS NULL', [agora, agora, planoId]);
        const emUso = existente.ativo === 1 && !existente.deleted_at;
        await this.db.run(
          // Plano que volta a ser usado com outra data começa uma contagem nova.
          `UPDATE planos SET nome = ?, historico_inicio = CASE WHEN ? AND historico_inicio IS NOT NULL AND data_inicio IS NOT ?
             THEN '[]' ELSE historico_inicio END,
             data_inicio = ?, ativo = 1, bloco_aplicado_id = NULL, deleted_at = NULL, updated_at = ?, dirty = 1 WHERE id = ?`,
          [plano.nome, emUso ? 0 : 1, dataInicio, emUso ? continuar ?? existente.data_inicio : dataInicio, agora, planoId]);
      } else {
        await this.db.run(
          'INSERT INTO planos (id, nome, data_inicio, ativo, bloco_aplicado_id, created_at, updated_at) VALUES (?, ?, ?, 1, NULL, ?, ?)',
          [planoId, plano.nome, dataInicio, agora, agora]);
      }
      await this.marcarOrigem(planoId, contaId, plano);

      for (const [indice, bloco] of plano.blocos.entries()) {
        const blocoId = idDoBloco(planoId, plano.versao, indice + 1);
        // O mesmo bloco da mesma versão volta com o mesmo id (reaproveita a linha apagada, se houver).
        await this.db.run(
          `INSERT INTO plano_blocos (id, plano_id, ordem, nome, objetivo, semanas, regra, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET plano_id = excluded.plano_id, ordem = excluded.ordem, nome = excluded.nome, objetivo = excluded.objetivo,
             semanas = excluded.semanas, regra = excluded.regra, updated_at = excluded.updated_at, deleted_at = NULL, dirty = 1`,
          [blocoId, planoId, indice + 1, bloco.nome, bloco.objetivo, bloco.semanas, bloco.regra, agora]);
        await this.guardarFichas(blocoId, contaId, bloco);
      }
      await esvaziarSemanaEmUso(this.db);
    });
  }

  /**
   * O plano veio pela conta (adotado ou atualizado noutro aparelho) com os blocos, mas sem as
   * fichas de cada dia, que não são sincronizadas. Põe as fichas do personal nos dias em que o
   * aluno não escolheu um treino próprio, sem mexer nos blocos nem nesses treinos. `false` se o
   * plano não está no aparelho.
   */
  async completarFichas(contaId: string, plano: PlanoPrescritoRecebido): Promise<boolean> {
    return this.db.withTransaction(async () => {
      const planoId = idDoPlanoLocal(contaId, plano.id);
      if (!await this.db.getFirst('SELECT id FROM planos WHERE id = ? AND deleted_at IS NULL', [planoId])) return false;
      const atual = await this.db.getFirst<PlanoEmUso>(PLANO_ATIVO);
      const emUso = atual?.id === planoId;
      // Em uso: a semana volta para o bloco, para as fichas entrarem com ele quando o bloco do dia for carregado.
      if (emUso) await guardarSemanaEmUso(this.db, atual, this.agora(), false);
      for (const [indice, bloco] of plano.blocos.entries()) {
        const blocoId = idDoBloco(planoId, plano.versao, indice + 1);
        if (await this.db.getFirst('SELECT id FROM plano_blocos WHERE id = ? AND deleted_at IS NULL', [blocoId])) await this.guardarFichas(blocoId, contaId, bloco);
      }
      await this.marcarOrigem(planoId, contaId, plano);
      if (emUso) {
        await this.db.run('UPDATE planos SET bloco_aplicado_id = NULL WHERE id = ?', [planoId]);
        await esvaziarSemanaEmUso(this.db);
      }
      return true;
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

  /** Acrescenta ao histórico o trecho que a mudança de posição encerra (só o plano em uso muda de posição). */
  private async guardarTrecho(planoId: string, contaId: string, blocoAplicadoId: string | null, hoje: Date): Promise<void> {
    const plano = await this.db.getFirst<{ data_inicio: string; historico_inicio: string | null; prescrito_versao: number | null }>(
      'SELECT data_inicio, historico_inicio, prescrito_versao FROM planos WHERE id = ?', [planoId]);
    if (!plano) return;
    // Sem as fichas da versão que está sendo encerrada (os blocos vieram pela conta e as fichas não foram
    // carregadas neste aparelho), não se sabe em que dias havia treino do personal: fica marcado como tal.
    const versaoDosBlocos = await this.versaoDosBlocos(planoId);
    const semFichas = versaoDosBlocos !== null && versaoDosBlocos !== plano.prescrito_versao;
    const linhas = await this.db.getAll<{ id: string; nome: string; objetivo: string; semanas: number | null }>(
      'SELECT id, nome, objetivo, semanas FROM plano_blocos WHERE plano_id = ? AND deleted_at IS NULL ORDER BY ordem, id', [planoId]);
    const blocos = [];
    for (const { id, nome, objetivo, semanas } of linhas) {
      const desconhecidos = semFichas && id.startsWith(`${planoId}:v`);
      blocos.push({ nome, objetivo, semanas, dias: desconhecidos ? null : await this.diasPrevistos(id, contaId, id === blocoAplicadoId) });
    }
    const historico = fecharTrecho(lerHistorico(plano.historico_inicio), plano.data_inicio, blocos, dataLocalIso(hoje));
    await this.db.run('UPDATE planos SET historico_inicio = ? WHERE id = ?', [JSON.stringify(historico), planoId]);
  }

  /**
   * Os dias com treino previsto num bloco, como o relatório do ciclo os conta: os da semana em uso
   * (bloco aplicado) ou da semana modelo guardada, com as fichas do personal desta conta.
   */
  private async diasPrevistos(blocoId: string, contaId: string, emUso: boolean): Promise<DiaSemana[]> {
    const linhas = emUso
      ? await this.db.getAll<{ dia_semana: DiaSemana }>(
        `SELECT dia_semana FROM plano_semanal WHERE treino_id IS NOT NULL
         UNION SELECT dia_semana FROM dias_plano_conectado_estado WHERE conta_id = ? AND aguardando_substituicao IS NULL`, [contaId])
      : await this.db.getAll<{ dia_semana: DiaSemana }>(
        `SELECT dia_semana FROM plano_bloco_dias WHERE bloco_id = ? AND treino_id IS NOT NULL
         UNION SELECT dia_semana FROM plano_bloco_dias_conectados WHERE bloco_id = ? AND conta_id = ?`, [blocoId, blocoId, contaId]);
    const previstos = new Set(linhas.map((linha) => linha.dia_semana));
    return DIAS_SEMANA.filter((dia) => previstos.has(dia));
  }

  /** De qual plano publicado este veio, e em que versão as fichas estão: só neste aparelho, não sobe para a conta. */
  private marcarOrigem(planoId: string, contaId: string, plano: PlanoPrescritoRecebido) {
    return this.db.run(
      'UPDATE planos SET prescrito_id = ?, prescrito_versao = ?, prescrito_por = ?, prescrito_conta_id = ? WHERE id = ?',
      [plano.id, plano.versao, plano.nomePersonal, contaId, planoId]);
  }

  /** Fichas do personal do bloco, nos dias sem treino próprio do aluno e sem ficha já guardada. */
  private async guardarFichas(blocoId: string, contaId: string, bloco: BlocoPrescritoRecebido) {
    for (const dia of bloco.dias) {
      if (!dia.prescricaoId || dia.indisponivel) continue;
      await this.db.run(
        `INSERT INTO plano_bloco_dias_conectados (bloco_id, conta_id, dia_semana, prescricao_id, nome, estado_rev)
         SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (
           SELECT 1 FROM plano_bloco_dias WHERE bloco_id = ? AND dia_semana = ? AND treino_id IS NOT NULL)
         ON CONFLICT (bloco_id, conta_id, dia_semana) DO NOTHING`,
        [blocoId, contaId, dia.dia, dia.prescricaoId, dia.nome ?? '', dia.estadoRev ?? 0, blocoId, dia.dia]);
    }
  }

  /** Guarda o plano sem perder nada. Plano do personal de outra conta não é marcado para subir: não é desta conta. */
  private async tirarDeUso(plano: PlanoEmUso, contaId: string, agora: string): Promise<void> {
    const daConta = !planoDeOutraConta(plano.id, contaId);
    await guardarSemanaEmUso(this.db, plano, agora, daConta);
    await this.db.run(
      'UPDATE planos SET ativo = 0, bloco_aplicado_id = NULL, updated_at = ?, dirty = CASE WHEN ? THEN 1 ELSE dirty END WHERE id = ?',
      [agora, daConta ? 1 : 0, plano.id]);
  }
}
