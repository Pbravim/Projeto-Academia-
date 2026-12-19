import type { ConsultaAssinaturaProfissional } from '@academia/contracts';
import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { FilaConviteAcompanhamentoService } from '../convites-acompanhamento/fila-convite-acompanhamento.service';
import { PrismaService } from '../prisma/prisma.service';

import { OFERTA_ASSINATURA_PROFISSIONAL } from './oferta-assinatura-profissional';
import {
  acessoDaAssinatura, acessoVigente, concedeAcesso, estadoDaAssinatura, type EventoCobranca, fimDaTolerancia, projetarAssinatura,
} from './projecao-assinatura';
import { PROVEDOR_COBRANCA, type ProvedorCobranca } from './provedor-cobranca';
import { transicaoPilotoDaConta } from './transicao-piloto';

/** Um evento que concede acesso só é aproveitável se trouxer a vigência inteira. */
function eventoAproveitavel(evento: EventoCobranca): boolean {
  if (!concedeAcesso(evento.tipo)) return true;
  return Boolean(evento.vigenciaInicio && evento.vigenciaFim && evento.vigenciaInicio < evento.vigenciaFim);
}

function porConta(eventos: readonly EventoCobranca[]): Map<string, EventoCobranca[]> {
  const grupos = new Map<string, EventoCobranca[]>();
  for (const evento of eventos) grupos.set(evento.userId, [...(grupos.get(evento.userId) ?? []), evento]);
  return grupos;
}

@Injectable()
export class AssinaturaProfissionalService {
  private readonly logger = new Logger(AssinaturaProfissionalService.name);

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
   */
  async processarEventos(eventos: readonly EventoCobranca[], agora: Date = new Date()): Promise<void> {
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

  async consultar(userId: string, agora: Date = new Date()): Promise<ConsultaAssinaturaProfissional> {
    const [assinatura, cadastro, vinculosAtivos] = await Promise.all([
      this.prisma.assinaturaProfissional.findUnique({ where: { userId } }),
      this.prisma.cadastroProfissional.findUnique({ where: { userId }, select: { limiteAlunosAtivos: true } }),
      this.prisma.vinculoAcompanhamento.count({ where: { personalId: userId, encerradoEm: null } }),
    ]);
    const acesso = acessoDaAssinatura(assinatura, agora);
    // Participante do piloto que ainda não contratou: do lançamento público em diante, o prazo conta do lançamento (#112).
    const transicao = acesso === 'sem-assinatura' ? await transicaoPilotoDaConta(this.prisma, userId, agora) : null;
    return {
      estado: estadoDaAssinatura(assinatura, agora),
      vigenciaInicio: assinatura?.vigenciaInicio?.toISOString() ?? null,
      vigenciaFim: assinatura?.vigenciaFim?.toISOString() ?? null,
      // Quem nunca teve assinatura e não está na transição do piloto não recebe estes campos: nada muda para a conta.
      ...(acesso !== 'sem-assinatura' && assinatura?.vigenciaFim
        ? { acesso, toleranciaFim: fimDaTolerancia(assinatura.vigenciaFim).toISOString() } : {}),
      ...(transicao ? { acesso: transicao.acesso, toleranciaFim: transicao.toleranciaFim.toISOString(), transicaoPiloto: true as const } : {}),
      limiteAlunosAtivos: cadastro?.limiteAlunosAtivos ?? null,
      vinculosAtivos,
      oferta: OFERTA_ASSINATURA_PROFISSIONAL,
    };
  }

  /** Reconsulta a porta do provedor e reaplica o que a conta já adquiriu. */
  async restaurar(userId: string): Promise<ConsultaAssinaturaProfissional> {
    let eventos: EventoCobranca[];
    try {
      eventos = await this.provedor.consultarEventos(userId);
    } catch (erro) {
      this.logger.error(`Falha ao reconsultar o provedor de cobrança da conta ${userId}.`, erro);
      throw new ServiceUnavailableException('Não foi possível consultar a assinatura agora. Tente novamente.');
    }
    // A restauração só reaplica acesso da própria conta, mesmo que o adaptador devolva mais.
    await this.processarEventos(eventos.filter((evento) => evento.userId === userId));
    return this.consultar(userId);
  }

  /** Devolve `true` quando a conta ficou com acesso vigente e o limite pode ter aberto vagas. */
  private async aplicarNaConta(
    tx: Prisma.TransactionClient, userId: string, eventos: EventoCobranca[], agora: Date,
  ): Promise<boolean> {
    // Mesmo lock de capacidade do aceite de convite e da fila: serializa a história da conta e o limite.
    await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))) AS lock`;
    const conta = await tx.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!conta) {
      this.logger.warn(`Eventos de cobrança ignorados: a conta ${userId} não existe.`);
      return false;
    }
    await this.avisarEventosDeOutraConta(tx, userId, eventos);
    await tx.eventoAssinaturaProfissional.createMany({
      data: eventos.map(({ provedor, eventoId, tipo, ocorridoEm, vigenciaInicio, vigenciaFim }) => ({
        userId, provedor, eventoId, tipo, ocorridoEm, vigenciaInicio, vigenciaFim,
      })),
      skipDuplicates: true,
    });
    const historia = await tx.eventoAssinaturaProfissional.findMany({ where: { userId } });
    const projecao = projetarAssinatura(historia);
    if (!projecao) return false;

    const capacidade = OFERTA_ASSINATURA_PROFISSIONAL.assinatura.vagas;
    const dados = { ...projecao, capacidade };
    await tx.assinaturaProfissional.upsert({ where: { userId }, create: { userId, ...dados }, update: dados });
    if (!acessoVigente(projecao, agora)) return false;
    // Guarda, uma única vez, o limite que o cadastro tinha antes de a assinatura elevá-lo (#111 volta a ele).
    await tx.$executeRaw`
      UPDATE assinaturas_profissionais AS a SET limite_alunos_ativos_anterior = c.limite_alunos_ativos
      FROM cadastros_profissionais AS c
      WHERE a.user_id = ${userId} AND c.user_id = a.user_id AND a.limite_alunos_ativos_anterior IS NULL`;
    // Só eleva. O fim da vigência não reduz o limite: tolerância e consulta (#109) suspendem as
    // operações pelo acesso derivado, e a renovação reencontra a capacidade; reduzir é regra de #111.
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
