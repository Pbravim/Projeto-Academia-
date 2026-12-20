import type { ConsultaCotaProfissionalIa } from '@academia/contracts';
import { Injectable } from '@nestjs/common';
import type { Prisma, UsoCotaProfissionalIa } from '@prisma/client';

import { COTA_PROFISSIONAL_IA } from '../assinatura-profissional/oferta-assinatura-profissional';
import { PrismaService } from '../prisma/prisma.service';

import {
  chaveValida, comecaNoFuturo, type MotivoLiberacaoCotaIa, type PedidoReservaCotaIa, type PeriodoDaCota, periodoEmCurso, periodoVigente,
  type ResultadoConfirmacaoCotaIa, type ResultadoConfirmacaoVigenteCotaIa, type ResultadoLiberacaoCotaIa, type ResultadoReservaCotaIa,
  TAMANHO_MAXIMO_CHAVE_COTA_IA, VALIDADE_RESERVA_COTA_IA_MS, type VigenciaDaAssinatura,
} from './cota-profissional-ia';

type Tx = Prisma.TransactionClient;

interface Travada { tx: Tx; assinatura: VigenciaDaAssinatura | null; uso: UsoCotaProfissionalIa | null }

/**
 * Controle da Cota profissional de IA. Quem executa uma operação de IA do personal (#135, #136):
 * 1. `reservar` antes de chamar a IA — sem assinatura vigente ou sem crédito, o pedido é recusado;
 * 2. `confirmar` quando a operação conclui — só aqui o Crédito de IA é consumido;
 * 3. `liberar` quando ela falha ou termina por informação insuficiente — nada é consumido.
 * As três chamadas usam a mesma chave de idempotência e podem ser repetidas à vontade.
 *
 * A chave é única POR EXECUÇÃO (ver `PedidoReservaCotaIa.chave`): uma chave nova a cada pedido do
 * personal, repetida só nas novas tentativas desse pedido. Chave confirmada responde `ja-concluida`
 * para sempre, também depois da renovação; chave reutilizada com outra `operacao` é recusada com
 * `chave-de-outra-operacao`.
 */
@Injectable()
export class CotaProfissionalIaService {
  constructor(private readonly prisma: PrismaService) {}

  async consultar(userId: string, agora: Date = new Date()): Promise<ConsultaCotaProfissionalIa> {
    const { creditosPorPeriodo } = COTA_PROFISSIONAL_IA;
    const assinatura = await this.prisma.assinaturaProfissional.findUnique({
      where: { userId }, select: { vigenciaInicio: true, vigenciaFim: true, canceladaEm: true },
    });
    const periodo = await this.periodo(this.prisma, userId, assinatura, agora);
    if (!periodo) {
      return { recusa: 'sem-assinatura-vigente', creditosPorPeriodo, saldo: 0, periodoFim: null, proximaRenovacao: null };
    }
    const saldo = Math.max(0, creditosPorPeriodo - await this.usados(this.prisma, userId, periodo, agora));
    const periodoFim = periodo.fim.toISOString();
    return {
      recusa: saldo > 0 ? null : 'sem-credito',
      creditosPorPeriodo, saldo, periodoFim,
      proximaRenovacao: periodo.renovacaoCancelada ? null : periodoFim,
    };
  }

  reservar({ userId, chave, operacao }: PedidoReservaCotaIa, agora: Date = new Date()): Promise<ResultadoReservaCotaIa> {
    return this.comAContaTravada(userId, chave, async ({ tx, assinatura, uso }) => {
      if (uso && uso.operacao !== operacao) return { resultado: 'chave-de-outra-operacao', operacaoGravada: uso.operacao };
      if (uso?.estado === 'CONFIRMADO') return { resultado: 'ja-concluida' };
      if (uso?.estado === 'RESERVADO' && uso.expiraEm > agora) return { resultado: 'em-andamento', expiraEm: uso.expiraEm };

      const periodo = await this.periodo(tx, userId, assinatura, agora);
      if (!periodo) return { resultado: 'recusada', motivo: 'sem-assinatura-vigente' };
      // A reserva vencida ou liberada desta chave não entra na conta: ela pede crédito como um pedido novo.
      if (await this.usados(tx, userId, periodo, agora) >= COTA_PROFISSIONAL_IA.creditosPorPeriodo) {
        return { resultado: 'recusada', motivo: 'sem-credito' };
      }
      const expiraEm = new Date(agora.getTime() + VALIDADE_RESERVA_COTA_IA_MS);
      const reserva = {
        operacao, estado: 'RESERVADO' as const, periodoInicio: periodo.inicio, reservadoEm: agora, expiraEm,
        confirmadoEm: null, liberadoEm: null, motivoLiberacao: null,
      };
      if (uso) await tx.usoCotaProfissionalIa.update({ where: this.daChave(userId, chave), data: reserva });
      else await tx.usoCotaProfissionalIa.create({ data: { userId, chaveIdempotencia: chave, ...reserva } });
      return { resultado: 'reservada', expiraEm };
    });
  }

  /**
   * Consome o crédito reservado. Uma operação que conclui depois da validade da reserva ainda
   * consome o seu crédito: a validade só impede que uma reserva abandonada segure a cota.
   */
  confirmar(userId: string, chave: string, agora: Date = new Date()): Promise<ResultadoConfirmacaoCotaIa> {
    return this.comAContaTravada(userId, chave, async ({ tx, uso }) => {
      if (!uso) return { resultado: 'reserva-inexistente' };
      if (uso.estado === 'LIBERADO') return { resultado: 'reserva-liberada' };
      if (uso.estado === 'RESERVADO') {
        await tx.usoCotaProfissionalIa.update({
          where: this.daChave(userId, chave), data: { estado: 'CONFIRMADO', confirmadoEm: agora },
        });
      }
      return { resultado: 'confirmada' };
    });
  }

  /**
   * Consome o crédito reservado DENTRO da transação de quem chama, para que o resultado da operação
   * e o consumo do crédito sejam gravados juntos ou não sejam gravados. Trava a conta como as demais
   * escritas da cota. Diferente de `confirmar`, não consome reserva vencida: depois da validade o
   * crédito pode já ter sido usado por outro pedido, e confirmar levaria o consumo acima da cota.
   */
  async confirmarVigente(tx: Tx, userId: string, chave: string, agora: Date = new Date()): Promise<ResultadoConfirmacaoVigenteCotaIa> {
    const { uso } = await this.travar(tx, userId, chave);
    if (!uso) return { resultado: 'reserva-inexistente' };
    if (uso.estado === 'LIBERADO') return { resultado: 'reserva-liberada' };
    if (uso.estado === 'RESERVADO') {
      if (uso.expiraEm <= agora) return { resultado: 'reserva-vencida' };
      await tx.usoCotaProfissionalIa.update({
        where: this.daChave(userId, chave), data: { estado: 'CONFIRMADO', confirmadoEm: agora },
      });
    }
    return { resultado: 'confirmada' };
  }

  /** A operação desta chave consumiu o seu crédito? Só leitura. */
  async consumido(userId: string, chave: string, operacao: PedidoReservaCotaIa['operacao']): Promise<boolean> {
    const uso = await this.prisma.usoCotaProfissionalIa.findUnique({ where: this.daChave(userId, chave) });
    return uso?.estado === 'CONFIRMADO' && uso.operacao === operacao;
  }

  /** Devolve o crédito de uma operação que falhou ou terminou por informação insuficiente. */
  liberar(
    userId: string, chave: string, motivo: MotivoLiberacaoCotaIa, agora: Date = new Date(),
  ): Promise<ResultadoLiberacaoCotaIa> {
    return this.comAContaTravada(userId, chave, async ({ tx, uso }) => {
      if (!uso) return { resultado: 'reserva-inexistente' };
      if (uso.estado === 'CONFIRMADO') return { resultado: 'ja-confirmada' };
      if (uso.estado === 'RESERVADO') {
        await tx.usoCotaProfissionalIa.update({
          where: this.daChave(userId, chave), data: { estado: 'LIBERADO', liberadoEm: agora, motivoLiberacao: motivo },
        });
      }
      return { resultado: 'liberada' };
    });
  }

  /**
   * Toda escrita da cota roda com a linha da assinatura da conta travada (`FOR UPDATE`): pedidos
   * concorrentes da mesma conta entram em fila e cada um decide já vendo o resultado do anterior,
   * e a vigência lida não muda no meio por um evento de cobrança. Conta sem linha de assinatura
   * nunca teve cota, então não há o que serializar.
   */
  private async comAContaTravada<R>(userId: string, chave: string, operar: (travada: Travada) => Promise<R>): Promise<R> {
    if (!chaveValida(chave)) {
      throw new RangeError(`A chave de idempotência precisa ter de 1 a ${TAMANHO_MAXIMO_CHAVE_COTA_IA} caracteres.`);
    }
    return this.prisma.$transaction(async (tx) => operar(await this.travar(tx, userId, chave)), { isolationLevel: 'ReadCommitted' });
  }

  private async travar(tx: Tx, userId: string, chave: string): Promise<Travada> {
    if (!chaveValida(chave)) {
      throw new RangeError(`A chave de idempotência precisa ter de 1 a ${TAMANHO_MAXIMO_CHAVE_COTA_IA} caracteres.`);
    }
    const [assinatura] = await tx.$queryRaw<VigenciaDaAssinatura[]>`
      SELECT vigencia_inicio AS "vigenciaInicio", vigencia_fim AS "vigenciaFim", cancelada_em AS "canceladaEm"
      FROM assinaturas_profissionais WHERE user_id = ${userId} FOR UPDATE`;
    const uso = await tx.usoCotaProfissionalIa.findUnique({ where: this.daChave(userId, chave) });
    return { tx, assinatura: assinatura ?? null, uso };
  }

  /**
   * Período em que a conta está agora. Quase sempre é a vigência gravada na assinatura; só quando
   * ela já aponta para um período que ainda não começou é que a história de eventos é relida.
   */
  private async periodo(
    cliente: Pick<Tx, 'eventoAssinaturaProfissional'>, userId: string, assinatura: VigenciaDaAssinatura | null, agora: Date,
  ): Promise<PeriodoDaCota | null> {
    if (!comecaNoFuturo(assinatura, agora)) return periodoVigente(assinatura, agora);
    return periodoEmCurso(await cliente.eventoAssinaturaProfissional.findMany({ where: { userId } }), agora);
  }

  /** Créditos ocupados no período: os consumidos e os de reservas ainda válidas. */
  private usados(cliente: Pick<Tx, 'usoCotaProfissionalIa'>, userId: string, periodo: PeriodoDaCota, agora: Date): Promise<number> {
    return cliente.usoCotaProfissionalIa.count({
      where: {
        userId, periodoInicio: periodo.inicio,
        OR: [{ estado: 'CONFIRMADO' }, { estado: 'RESERVADO', expiraEm: { gt: agora } }],
      },
    });
  }

  private daChave(userId: string, chaveIdempotencia: string) {
    return { userId_chaveIdempotencia: { userId, chaveIdempotencia } };
  }
}
