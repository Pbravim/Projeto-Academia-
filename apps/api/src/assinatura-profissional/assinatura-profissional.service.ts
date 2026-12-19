import type { ConsultaAssinaturaProfissional } from '@academia/contracts';
import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { FilaConviteAcompanhamentoService } from '../convites-acompanhamento/fila-convite-acompanhamento.service';
import { PrismaService } from '../prisma/prisma.service';

import {
  contarBlocosVigentes, contasComBlocoVencido, eventoDeBlocoAproveitavel, reduzirLimiteConcedido, registrarEventosDeBlocos,
  relogioDoBanco,
} from './blocos-adicionais';
import { OFERTA_ASSINATURA_PROFISSIONAL } from './oferta-assinatura-profissional';
import {
  acessoDaAssinatura, acessoVigente, concedeAcesso, estadoDaAssinatura, type EventoCobranca, fimDaTolerancia, projetarAssinatura,
} from './projecao-assinatura';
import { capacidadeComBlocos, type EventoBlocoAdicional } from './projecao-blocos-adicionais';
import { PROVEDOR_COBRANCA, type ProvedorCobranca } from './provedor-cobranca';
import { ajustarVinculosAoLimite } from './reducao-capacidade';
import { transicaoPilotoDaConta } from './transicao-piloto';

const CONTAS_POR_VARREDURA = 100;

/** Um evento que concede acesso só é aproveitável se trouxer a vigência inteira. */
function eventoAproveitavel(evento: EventoCobranca): boolean {
  if (!concedeAcesso(evento.tipo)) return true;
  return Boolean(evento.vigenciaInicio && evento.vigenciaFim && evento.vigenciaInicio < evento.vigenciaFim);
}

function porConta<E extends { userId: string }>(eventos: readonly E[]): Map<string, E[]> {
  const grupos = new Map<string, E[]>();
  for (const evento of eventos) grupos.set(evento.userId, [...(grupos.get(evento.userId) ?? []), evento]);
  return grupos;
}

/** Dos vínculos não encerrados do personal, quantos estão em Modo de consulta pela redução de capacidade (#111). */
const CONTAGEM_EM_CONSULTA = {
  select: { _count: { select: { vinculosComoPersonal: { where: { encerradoEm: null, emConsulta: { some: {} } } } } } },
} as const;

function vinculosEmConsultaDe(cadastro: { user?: { _count: { vinculosComoPersonal: number } } } | null): number {
  return cadastro?.user?._count.vinculosComoPersonal ?? 0;
}

@Injectable()
export class AssinaturaProfissionalService {
  private readonly logger = new Logger(AssinaturaProfissionalService.name);
  private cursorVarredura = '';
  private readonly limitePorVarredura = CONTAS_POR_VARREDURA;

  constructor(
    private readonly prisma: PrismaService,
    private readonly fila: FilaConviteAcompanhamentoService,
    @Inject(PROVEDOR_COBRANCA) private readonly provedor: ProvedorCobranca,
  ) {}

  /**
   * Entrada única dos eventos do provedor de cobrança (notificação ou restauração).
   * Idempotente: o evento é gravado uma vez por (provedor, eventoId) e a assinatura é
   * recalculada a partir de toda a história da conta, então repetição, atraso e ordem
   * trocada levam sempre à mesma vigência e à mesma capacidade.
   *
   * Sem `agora`, cada conta usa o relógio do banco lido DEPOIS do lock de capacidade: quem
   * esperou pelo lock não recalcula com a hora de antes da espera.
   */
  async processarEventos(eventos: readonly EventoCobranca[], agora?: Date): Promise<void> {
    const aproveitaveis = eventos.filter((evento) => {
      const aproveitavel = eventoAproveitavel(evento);
      if (!aproveitavel) this.logger.warn(`Evento ${evento.provedor}/${evento.eventoId} ignorado: concede acesso sem vigência válida.`);
      return aproveitavel;
    });
    for (const [userId, daConta] of porConta(aproveitaveis)) {
      const abriuCapacidade = await this.prisma.$transaction(
        (tx) => this.aplicarNaConta(tx, userId, daConta, agora),
        { isolationLevel: 'ReadCommitted' },
      );
      if (abriuCapacidade) await this.preencherVagas(userId);
    }
  }

  /**
   * Entrada dos eventos de blocos adicionais (contratação, renovação, cancelamento, expiração).
   * Idempotente como a da assinatura: cada bloco é recalculado a partir de toda a sua história e
   * a capacidade conta BLOCOS vigentes, então confirmação repetida ou fora de ordem não a dobra.
   */
  async processarEventosDeBlocos(eventos: readonly EventoBlocoAdicional[], agora?: Date): Promise<void> {
    const aproveitaveis = eventos.filter((evento) => {
      const aproveitavel = eventoDeBlocoAproveitavel(evento);
      if (!aproveitavel) this.logger.warn(`Evento de bloco ${evento.provedor}/${evento.eventoId} ignorado: sem bloco ou sem vigência válida.`);
      return aproveitavel;
    });
    for (const [userId, daConta] of porConta(aproveitaveis)) {
      const abriuCapacidade = await this.prisma.$transaction(async (tx) => {
        if (!(await this.travarConta(tx, userId))) return false;
        await registrarEventosDeBlocos(tx, userId, daConta, (aviso) => this.logger.warn(aviso));
        return this.aplicarCapacidade(tx, userId, agora ?? await relogioDoBanco(tx));
      }, { isolationLevel: 'ReadCommitted' });
      if (abriuCapacidade) await this.preencherVagas(userId);
    }
  }

  /**
   * Um bloco que chega ao fim da vigência sem evento do provedor deixa de somar vagas mesmo assim:
   * a varredura periódica reaplica a capacidade das contas que ainda o contam. Cada execução
   * avança um cursor por conta, como a varredura da fila, e recomeça ao chegar ao fim.
   */
  async reaplicarCapacidadesVencidas(agora?: Date): Promise<void> {
    const contas = await contasComBlocoVencido(this.prisma, { agora, aposUserId: this.cursorVarredura, limite: this.limitePorVarredura });
    if (!contas.length) { this.cursorVarredura = ''; return; }
    for (const userId of contas) {
      this.cursorVarredura = userId;
      try {
        await this.prisma.$transaction(
          async (tx) => (await this.travarConta(tx, userId)) && this.aplicarCapacidade(tx, userId, agora ?? await relogioDoBanco(tx)),
          { isolationLevel: 'ReadCommitted' },
        );
      } catch (erro) {
        this.logger.error(`Falha ao reaplicar a capacidade da conta ${userId}; a próxima varredura tentará de novo.`, erro);
      }
    }
  }

  async consultar(userId: string, agora: Date = new Date()): Promise<ConsultaAssinaturaProfissional> {
    const [assinatura, cadastro, vinculosAtivos] = await Promise.all([
      this.prisma.assinaturaProfissional.findUnique({ where: { userId } }),
      this.prisma.cadastroProfissional.findUnique({ where: { userId }, select: { limiteAlunosAtivos: true, user: CONTAGEM_EM_CONSULTA } }),
      this.prisma.vinculoAcompanhamento.count({ where: { personalId: userId, encerradoEm: null } }),
    ]);
    const acesso = acessoDaAssinatura(assinatura, agora);
    const vinculosEmConsulta = vinculosEmConsultaDe(cadastro);
    // Participante do piloto que ainda não contratou: do lançamento público em diante, o prazo conta do lançamento (#112).
    const transicao = acesso === 'sem-assinatura' ? await transicaoPilotoDaConta(this.prisma, userId, agora) : null;
    return {
      estado: estadoDaAssinatura(assinatura, agora),
      vigenciaInicio: assinatura?.vigenciaInicio?.toISOString() ?? null,
      vigenciaFim: assinatura?.vigenciaFim?.toISOString() ?? null,
      // Quem nunca teve assinatura e não está na transição do piloto não recebe estes campos: nada muda para a conta.
      ...(acesso !== 'sem-assinatura' && assinatura?.vigenciaFim
        ? {
          acesso, toleranciaFim: fimDaTolerancia(assinatura.vigenciaFim).toISOString(),
          capacidadeTotal: assinatura.capacidade, blocosAdicionais: assinatura.blocosAdicionais,
        } : {}),
      ...(transicao ? { acesso: transicao.acesso, toleranciaFim: transicao.toleranciaFim.toISOString(), transicaoPiloto: true as const } : {}),
      limiteAlunosAtivos: cadastro?.limiteAlunosAtivos ?? null,
      vinculosAtivos,
      // Os vínculos em consulta pela redução (#111) seguem dentro de `vinculosAtivos`; aqui vai quantos são.
      ...(vinculosEmConsulta > 0 ? { vinculosEmConsulta } : {}),
      oferta: OFERTA_ASSINATURA_PROFISSIONAL,
    };
  }

  /** Reconsulta a porta do provedor e reaplica o que a conta já adquiriu. */
  async restaurar(userId: string): Promise<ConsultaAssinaturaProfissional> {
    let eventos: EventoCobranca[];
    let deBlocos: EventoBlocoAdicional[];
    try {
      eventos = await this.provedor.consultarEventos(userId);
      deBlocos = await this.provedor.consultarEventosDeBlocos?.(userId) ?? [];
    } catch (erro) {
      this.logger.error(`Falha ao reconsultar o provedor de cobrança da conta ${userId}.`, erro);
      throw new ServiceUnavailableException('Não foi possível consultar a assinatura agora. Tente novamente.');
    }
    // A restauração só reaplica acesso da própria conta, mesmo que o adaptador devolva mais.
    // Os blocos entram antes: a assinatura, ao ser reaplicada, já os encontra na capacidade.
    await this.processarEventosDeBlocos(deBlocos.filter((evento) => evento.userId === userId));
    await this.processarEventos(eventos.filter((evento) => evento.userId === userId));
    return this.consultar(userId);
  }

  /** Devolve `true` quando a conta ficou com acesso vigente e o limite pode ter aberto vagas. */
  private async aplicarNaConta(
    tx: Prisma.TransactionClient, userId: string, eventos: EventoCobranca[], agora?: Date,
  ): Promise<boolean> {
    if (!(await this.travarConta(tx, userId))) return false;
    await this.avisarEventosDeOutraConta(tx, userId, eventos);
    await tx.eventoAssinaturaProfissional.createMany({
      data: eventos.map(({ provedor, eventoId, tipo, ocorridoEm, vigenciaInicio, vigenciaFim }) => ({
        userId, provedor, eventoId, tipo, ocorridoEm, vigenciaInicio, vigenciaFim,
      })),
      skipDuplicates: true,
    });
    return this.aplicarCapacidade(tx, userId, agora ?? await relogioDoBanco(tx));
  }

  /** Segura o lock de capacidade da conta; devolve `false` (e avisa) quando a conta não existe. */
  private async travarConta(tx: Prisma.TransactionClient, userId: string): Promise<boolean> {
    // Mesmo lock de capacidade do aceite de convite e da fila: serializa a história da conta e o limite.
    await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))) AS lock`;
    const conta = await tx.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!conta) this.logger.warn(`Eventos de cobrança ignorados: a conta ${userId} não existe.`);
    return Boolean(conta);
  }

  /**
   * Recalcula a assinatura e a capacidade (vagas da oferta + blocos adicionais vigentes) e as
   * aplica ao limite de alunos ativos. Devolve `true` quando a conta ficou com acesso vigente.
   */
  private async aplicarCapacidade(tx: Prisma.TransactionClient, userId: string, agora: Date): Promise<boolean> {
    const historia = await tx.eventoAssinaturaProfissional.findMany({ where: { userId } });
    const projecao = projetarAssinatura(historia);
    if (!projecao) return false;

    const blocosAdicionais = await contarBlocosVigentes(tx, userId, agora);
    const capacidade = capacidadeComBlocos(blocosAdicionais);
    const vigente = acessoVigente(projecao, agora);
    // Antes de gravar a nova capacidade aplicada: a redução compara com a que estava em vigor.
    // Roda também com a assinatura vencida, para o bloco que termina na tolerância ou na consulta.
    await reduzirLimiteConcedido(tx, userId, capacidade);
    const dados = { ...projecao, capacidade, blocosAdicionais, ...(vigente ? { capacidadeAplicada: capacidade } : {}) };
    await tx.assinaturaProfissional.upsert({ where: { userId }, create: { userId, ...dados }, update: dados });
    // Com o limite que resulta deste processamento: os excedentes passam à consulta e, se abriu
    // capacidade, os vínculos em consulta voltam à ativa antes de a fila andar (#111).
    await ajustarVinculosAoLimite(tx, userId, { capacidadeVigente: vigente ? capacidade : 0 });
    if (!vigente) return false;
    // Guarda, uma única vez, o limite que o cadastro tinha antes de a assinatura elevá-lo (#111 volta a ele).
    await tx.$executeRaw`
      UPDATE assinaturas_profissionais AS a SET limite_alunos_ativos_anterior = c.limite_alunos_ativos
      FROM cadastros_profissionais AS c
      WHERE a.user_id = ${userId} AND c.user_id = a.user_id AND a.limite_alunos_ativos_anterior IS NULL`;
    // O fim da vigência da ASSINATURA não reduz o limite: tolerância e consulta (#109) suspendem as
    // operações pelo acesso derivado, e a renovação reencontra a capacidade. Já o fim de um bloco
    // adicional baixa o limite concedido (`reduzirLimiteConcedido`, acima), vigente ou não.
    await tx.$executeRaw`
      UPDATE cadastros_profissionais SET limite_alunos_ativos = GREATEST(limite_alunos_ativos, ${capacidade})
      WHERE user_id = ${userId}`;
    return true;
  }

  /**
   * O `skipDuplicates` descarta em silêncio um (provedor, eventoId) já gravado. Para a MESMA conta
   * isso é a idempotência; para OUTRA conta é um sinal de adaptador ou provedor incoerente, e
   * precisa aparecer no log — só com identificadores, sem dado pessoal.
   */
  private async avisarEventosDeOutraConta(
    tx: Prisma.TransactionClient, userId: string, eventos: EventoCobranca[],
  ): Promise<void> {
    const deOutraConta = await tx.eventoAssinaturaProfissional.findMany({
      where: { userId: { not: userId }, OR: eventos.map(({ provedor, eventoId }) => ({ provedor, eventoId })) },
      select: { provedor: true, eventoId: true, userId: true },
    });
    for (const gravado of deOutraConta) {
      this.logger.warn(
        `Evento ${gravado.provedor}/${gravado.eventoId} ignorado para a conta ${userId}: já pertence à conta ${gravado.userId}.`,
      );
    }
  }

  private async preencherVagas(userId: string): Promise<void> {
    try {
      await this.fila.reconciliar(userId);
    } catch (erro) {
      // A assinatura já está gravada; a varredura periódica da fila retoma os aceites em espera.
      this.logger.error(`Falha ao reconciliar a fila do personal ${userId} após evento de assinatura.`, erro);
    }
  }
}
