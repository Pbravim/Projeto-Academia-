import { createHash } from 'node:crypto';

import type {
  CodigoErroGeracaoTreinoIa, GeracaoTreinoIaConcluida, GerarTreinoIa, PropostaTreinoIa, ResultadoGeracaoTreinoIa, TipoGeracaoTreinoIa,
} from '@academia/contracts';
import {
  ConflictException, ForbiddenException, HttpException, Inject, Injectable, Logger, ServiceUnavailableException, UnprocessableEntityException,
} from '@nestjs/common';
import { type GeracaoTreinoIa, Prisma } from '@prisma/client';

import { CotaProfissionalIaService } from '../cota-profissional-ia/cota-profissional-ia.service';
import { PrismaService } from '../prisma/prisma.service';
import { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { catalogoParaIa, contextoDoAluno } from './contexto-aluno-ia';
import { MAXIMO_RESPOSTAS_DO_PEDIDO, perguntasValidas, propostaValida } from './proposta-treino-ia';
import { type PedidoGeracaoTreinoIa, PedidoIaGrandeDemaisError, PROVEDOR_IA_TREINO, type ProvedorIaTreino } from './provedor-ia-treino';

/** Quanto a aplicação espera pela IA. Fica bem abaixo da validade da reserva do crédito. */
export const TEMPO_LIMITE_IA_MS = 120_000;
export const TEMPO_LIMITE_IA = Symbol('TEMPO_LIMITE_IA');
/** Gerações concluídas mais recentes que o personal pode reabrir num vínculo. */
export const MAXIMO_GERACOES_RECENTES = 3;

const MENSAGENS: Record<CodigoErroGeracaoTreinoIa, string> = {
  COTA_IA_SEM_ASSINATURA_VIGENTE: 'A Cota profissional de IA exige a Assinatura profissional vigente.',
  COTA_IA_SEM_CREDITO: 'Os Créditos de IA deste período acabaram. A cota renova com a assinatura.',
  GERACAO_IA_EM_ANDAMENTO: 'Este pedido já está sendo processado. Aguarde a resposta.',
  GERACAO_IA_ID_REUTILIZADO: 'Use um novo identificador para fazer outro pedido.',
  IA_PEDIDO_GRANDE_DEMAIS: 'Este acompanhamento tem dados demais para a IA analisar de uma vez. Nenhum crédito foi consumido.',
  IA_INDISPONIVEL: 'A IA não conseguiu gerar a proposta agora. Nenhum crédito foi consumido; tente de novo.',
};

function erro(status: 403 | 409 | 422 | 503, code: CodigoErroGeracaoTreinoIa): HttpException {
  const corpo = { statusCode: status, code, message: MENSAGENS[code] };
  if (status === 403) return new ForbiddenException(corpo);
  if (status === 422) return new UnprocessableEntityException(corpo);
  return status === 409 ? new ConflictException(corpo) : new ServiceUnavailableException(corpo);
}

class TempoLimiteIaError extends Error {}

/** A reserva deixou de valer antes da conclusão: nada é gravado nem consumido. */
class ReservaPerdidaError extends Error {}

/** Desiste da IA depois de `ms`: a reserva do crédito não pode ficar presa a uma chamada pendurada. */
export function comTempoLimite<T>(promessa: Promise<T>, ms: number): Promise<T> {
  let relogio: NodeJS.Timeout;
  const limite = new Promise<never>((_, rejeitar) => {
    relogio = setTimeout(() => rejeitar(new TempoLimiteIaError(`A IA não respondeu em ${ms} ms.`)), ms);
  });
  return Promise.race([promessa, limite]).finally(() => clearTimeout(relogio));
}

/** O mesmo id com outro conteúdo é outro pedido: a impressão cobre tudo que muda a proposta. */
function impressaoDoPedido(dados: GerarTreinoIa): string {
  const normalizado = [
    dados.vinculoId, dados.tipo, dados.disponibilidadeDias ?? null, dados.duracaoSessaoMinutos ?? null,
    dados.equipamentos ?? null, dados.orientacoes ?? null, (dados.respostas ?? []).map(({ pergunta, resposta }) => [pergunta, resposta]),
  ];
  return createHash('sha256').update(JSON.stringify(normalizado)).digest('hex');
}

function concluida(geracao: GeracaoTreinoIa): GeracaoTreinoIaConcluida {
  return {
    id: geracao.id, vinculoId: geracao.vinculoId, tipo: geracao.tipo as TipoGeracaoTreinoIa, estado: 'proposta',
    concluidaEm: geracao.concluidaEm.toISOString(), proposta: geracao.proposta as unknown as PropostaTreinoIa,
  };
}

/**
 * Geração de treino com IA para um aluno (#135). O resultado é sempre uma PROPOSTA devolvida ao
 * personal: este serviço não cria prescrição nem proposta de plano. O personal revisa, edita e
 * publica pelas rotas de prescrição, que aplicam as próprias regras.
 *
 * Um pedido concluído consome um Crédito de IA; pergunta por informação insuficiente e falha não
 * consomem. A ordem é: gate do vínculo, reserva do crédito, chamada da IA e, numa única transação,
 * confirmação do crédito e gravação da proposta. Proposta gravada e crédito consumido existem
 * juntos ou não existem; uma proposta só é entregue (na resposta, na repetição e na consulta das
 * recentes) com o crédito dela CONFIRMADO. Reserva vencida não é confirmada: o pedido falha sem
 * consumir, e a nova tentativa reserva de novo respeitando o saldo.
 */
@Injectable()
export class GeracaoTreinoIaService {
  private readonly logger = new Logger(GeracaoTreinoIaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly vinculos: VinculoAcompanhamentoPolicy,
    private readonly cota: CotaProfissionalIaService,
    @Inject(PROVEDOR_IA_TREINO) private readonly provedor: ProvedorIaTreino,
    @Inject(TEMPO_LIMITE_IA) private readonly tempoLimiteMs: number,
  ) {}

  async gerar(personalId: string, dados: GerarTreinoIa): Promise<ResultadoGeracaoTreinoIa> {
    const impressao = impressaoDoPedido(dados);
    // Gate e leitura na mesma transação: a IA só recebe o que valia quando o vínculo foi autorizado.
    const { pedido, existente } = await this.prisma.$transaction(async (tx) => {
      const par = await this.vinculos.exigirAcompanhamentoDoPersonal(tx, personalId, dados.vinculoId, 'atendimento');
      const gravada = await tx.geracaoTreinoIa.findUnique({ where: { id: dados.id } });
      if (gravada) return { existente: gravada, pedido: null };
      const montado: PedidoGeracaoTreinoIa = {
        tipo: dados.tipo,
        preferencias: {
          ...(dados.disponibilidadeDias === undefined ? {} : { disponibilidadeDias: dados.disponibilidadeDias }),
          ...(dados.duracaoSessaoMinutos === undefined ? {} : { duracaoSessaoMinutos: dados.duracaoSessaoMinutos }),
          ...(dados.equipamentos ? { equipamentos: dados.equipamentos } : {}),
          ...(dados.orientacoes ? { orientacoes: dados.orientacoes } : {}),
          respostas: (dados.respostas ?? []).map(({ pergunta, resposta }) => ({ pergunta, resposta })),
        },
        contexto: await contextoDoAluno(tx, dados.vinculoId, par),
        catalogo: await catalogoParaIa(tx, personalId),
        // As respostas se acumulam a cada rodada: a IA só pergunta o que ainda cabe no pedido.
        maximoPerguntas: Math.max(0, MAXIMO_RESPOSTAS_DO_PEDIDO - (dados.respostas?.length ?? 0)),
      };
      return { existente: null, pedido: montado };
    }, { isolationLevel: 'ReadCommitted' });

    if (existente) return this.repetir(personalId, existente, impressao);

    // Um pedido igual concluiu entre a leitura acima e a reserva: entrega a proposta dele.
    const jaConcluida = await this.reservarCredito(personalId, dados, impressao);
    if (jaConcluida) return this.repetir(personalId, jaConcluida, impressao);

    const resposta = await this.chamarIa(personalId, dados, pedido);
    if ('perguntas' in resposta) {
      await this.cota.liberar(personalId, dados.id, 'INFORMACAO_INSUFICIENTE');
      return { id: dados.id, estado: 'perguntas', perguntas: resposta.perguntas };
    }
    return this.concluir(personalId, dados, impressao, resposta.proposta);
  }

  /** Reserva o crédito do pedido. Volta sem nada com a reserva feita, ou com a proposta do pedido já concluído antes. */
  private async reservarCredito(personalId: string, dados: GerarTreinoIa, impressao: string): Promise<GeracaoTreinoIa | null> {
    const reserva = await this.cota.reservar({ userId: personalId, chave: dados.id, operacao: 'GERACAO_TREINO' });
    if (reserva.resultado === 'reservada') return null;
    if (reserva.resultado === 'recusada') {
      throw erro(403, reserva.motivo === 'sem-credito' ? 'COTA_IA_SEM_CREDITO' : 'COTA_IA_SEM_ASSINATURA_VIGENTE');
    }
    if (reserva.resultado === 'em-andamento') throw erro(409, 'GERACAO_IA_EM_ANDAMENTO');
    if (reserva.resultado === 'ja-concluida') {
      const gravada = await this.prisma.geracaoTreinoIa.findUnique({ where: { id: dados.id } });
      if (gravada?.personalId === personalId && gravada.impressao === impressao) return gravada;
    }
    // Chave de outra operação, ou concluída sem proposta deste pedido: nunca devolve resultado alheio.
    throw erro(409, 'GERACAO_IA_ID_REUTILIZADO');
  }

  /** Chama o provedor e valida a saída. Qualquer falha libera a reserva: falha não consome crédito. */
  private async chamarIa(
    personalId: string, dados: GerarTreinoIa, pedido: PedidoGeracaoTreinoIa,
  ): Promise<{ proposta: PropostaTreinoIa } | { perguntas: string[] }> {
    try {
      const resposta = await comTempoLimite(this.provedor.gerarTreino(pedido), this.tempoLimiteMs);
      return resposta.tipo === 'concluida'
        ? { proposta: propostaValida(dados.tipo, resposta.resultado, pedido.catalogo) }
        : { perguntas: perguntasValidas(resposta.perguntas, pedido.maximoPerguntas) };
    } catch (falha) {
      await this.cota.liberar(personalId, dados.id, 'FALHA');
      // O motivo fica no log do servidor; o personal recebe só o código, sem detalhe do provedor.
      this.logger.warn(`Geração de treino com IA falhou: ${falha instanceof Error ? falha.message : String(falha)}`);
      if (falha instanceof PedidoIaGrandeDemaisError) throw erro(422, 'IA_PEDIDO_GRANDE_DEMAIS');
      throw erro(503, 'IA_INDISPONIVEL');
    }
  }

  /**
   * Gerações concluídas mais recentes do vínculo, para o personal reabrir uma proposta já paga.
   * Só entra proposta cujo Crédito de IA está CONFIRMADO.
   */
  recentes(personalId: string, vinculoId: string): Promise<GeracaoTreinoIaConcluida[]> {
    return this.prisma.$transaction(async (tx) => {
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, personalId, vinculoId, 'consulta');
      const pagas = await tx.$queryRaw<{ id: string }[]>`
        SELECT g.id FROM geracoes_treino_ia g
        JOIN usos_cota_profissional_ia u ON u.user_id = g.personal_id AND u.chave_idempotencia = g.id
        WHERE g.vinculo_id = ${vinculoId} AND g.personal_id = ${personalId}
          AND u.estado = 'CONFIRMADO' AND u.operacao = 'GERACAO_TREINO'
        ORDER BY g.concluida_em DESC, g.id ASC LIMIT ${MAXIMO_GERACOES_RECENTES}`;
      const geracoes = await tx.geracaoTreinoIa.findMany({
        where: { id: { in: pagas.map(({ id }) => id) } }, orderBy: [{ concluidaEm: 'desc' }, { id: 'asc' }],
      });
      return geracoes.map(concluida);
    }, { isolationLevel: 'ReadCommitted' });
  }

  /** Confirma o crédito e grava a proposta juntos: sem um, o outro não fica. */
  private async concluir(personalId: string, dados: GerarTreinoIa, impressao: string, proposta: PropostaTreinoIa) {
    try {
      const gravada = await this.prisma.$transaction(async (tx) => {
        const { resultado } = await this.cota.confirmarVigente(tx, personalId, dados.id);
        if (resultado !== 'confirmada') throw new ReservaPerdidaError(resultado);
        return tx.geracaoTreinoIa.create({
          data: { id: dados.id, personalId, vinculoId: dados.vinculoId, tipo: dados.tipo, impressao, proposta: proposta as object },
        });
      }, { isolationLevel: 'ReadCommitted' });
      return concluida(gravada);
    } catch (falha) {
      // Nada foi gravado nem consumido. Devolve a reserva para a nova tentativa não esperar a validade.
      await this.cota.liberar(personalId, dados.id, 'FALHA').catch((erroAoLiberar: unknown) => {
        this.logger.error(`Reserva da geração ${dados.id} não foi liberada: ${String(erroAoLiberar)}`);
      });
      // O id é chave da tabela inteira, e a reserva é por conta: outro personal concluiu com o mesmo id neste intervalo.
      if (falha instanceof Prisma.PrismaClientKnownRequestError && falha.code === 'P2002') throw erro(409, 'GERACAO_IA_ID_REUTILIZADO');
      if (!(falha instanceof ReservaPerdidaError)) throw falha;
      this.logger.warn(`Geração ${dados.id} concluiu com a reserva em "${falha.message}": nada consumido nem entregue.`);
      throw erro(503, 'IA_INDISPONIVEL');
    }
  }

  /** Entrega a proposta já gravada deste pedido. Nunca confirma nada: só entrega com o crédito já consumido. */
  private async repetir(personalId: string, gravada: GeracaoTreinoIa, impressao: string): Promise<GeracaoTreinoIaConcluida> {
    if (gravada.personalId !== personalId || gravada.impressao !== impressao) throw erro(409, 'GERACAO_IA_ID_REUTILIZADO');
    if (!await this.cota.consumido(personalId, gravada.id, 'GERACAO_TREINO')) {
      // Proposta gravada sem crédito confirmado (só de versão anterior ou escrita manual): não entrega de graça.
      this.logger.error(`Geração ${gravada.id} gravada sem crédito confirmado.`);
      throw erro(409, 'GERACAO_IA_ID_REUTILIZADO');
    }
    return concluida(gravada);
  }
}
