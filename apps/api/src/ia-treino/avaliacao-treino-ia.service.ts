import { createHash } from 'node:crypto';

import type {
  AvaliacaoTreinoIaConcluida, AvaliarTreinoIa, CodigoErroAvaliacaoTreinoIa, DecidirPropostaAlteracaoIa, ExercicioDePrescricao,
  ParametrosPrescricao, PrescricaoRecebida, ProblemaAvaliacaoIa, PropostaAlteracaoIa, ResultadoAvaliacaoTreinoIa,
} from '@academia/contracts';
import {
  BadRequestException, ConflictException, ForbiddenException, HttpException, Inject, Injectable, Logger, NotFoundException,
  ServiceUnavailableException, UnprocessableEntityException,
} from '@nestjs/common';
import { type AvaliacaoTreinoIa, Prisma } from '@prisma/client';

import { CotaProfissionalIaService } from '../cota-profissional-ia/cota-profissional-ia.service';
import type { ConteudoFicha } from '../prescricoes/prescricao-recomendacoes';
import { FichaMudouError, PrescricoesService } from '../prescricoes/prescricoes.service';
import { PrismaService } from '../prisma/prisma.service';
import { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { catalogoParaIa, contextoComFichas, type FichaAvaliada } from './contexto-aluno-ia';
import { comTempoLimite, TEMPO_LIMITE_IA } from './geracao-treino-ia.service';
import { MAXIMO_RESPOSTAS_DO_PEDIDO, perguntasValidas } from './proposta-treino-ia';
import { type PedidoAvaliacaoTreinoIa, PedidoIaGrandeDemaisError, PROVEDOR_IA_TREINO, type ProvedorIaTreino } from './provedor-ia-treino';
import { type RelatorioAvaliacaoIa, relatorioValido } from './relatorio-avaliacao-ia';

/** Avaliações concluídas mais recentes que o personal pode reabrir num vínculo. */
export const MAXIMO_AVALIACOES_RECENTES = 3;
const OPERACAO = 'AVALIACAO_TREINO';

const MENSAGENS: Record<CodigoErroAvaliacaoTreinoIa, string> = {
  COTA_IA_SEM_ASSINATURA_VIGENTE: 'A Cota profissional de IA exige a Assinatura profissional vigente.',
  COTA_IA_SEM_CREDITO: 'Os Créditos de IA deste período acabaram. A cota renova com a assinatura.',
  AVALIACAO_IA_EM_ANDAMENTO: 'Este pedido já está sendo processado. Aguarde a resposta.',
  AVALIACAO_IA_ID_REUTILIZADO: 'Use um novo identificador para fazer outro pedido.',
  AVALIACAO_IA_SEM_FICHA: 'Este acompanhamento não tem ficha vigente para avaliar.',
  IA_PEDIDO_GRANDE_DEMAIS: 'Este acompanhamento tem dados demais para a IA analisar de uma vez. Nenhum crédito foi consumido.',
  IA_INDISPONIVEL: 'A IA não conseguiu avaliar o treino agora. Nenhum crédito foi consumido; tente de novo.',
  FICHA_ALTERADA_DESDE_A_AVALIACAO: 'A ficha mudou depois da avaliação. A proposta não foi aplicada.',
  PROPOSTA_IA_JA_DECIDIDA: 'Esta proposta já tem outra decisão registrada.',
  PROPOSTA_IA_NAO_APLICAVEL: 'O exercício proposto não está mais no seu catálogo. A proposta não foi aplicada.',
};

function erro(status: 403 | 409 | 422 | 503, code: CodigoErroAvaliacaoTreinoIa): HttpException {
  const corpo = { statusCode: status, code, message: MENSAGENS[code] };
  if (status === 403) return new ForbiddenException(corpo);
  if (status === 422) return new UnprocessableEntityException(corpo);
  return status === 409 ? new ConflictException(corpo) : new ServiceUnavailableException(corpo);
}

/** A reserva deixou de valer antes da conclusão: nada é gravado nem consumido. */
class ReservaPerdidaError extends Error {}

/** O mesmo id com outro conteúdo é outro pedido: a impressão cobre tudo que muda o relatório. */
function impressaoDoPedido(dados: AvaliarTreinoIa): string {
  const normalizado = [dados.vinculoId, dados.orientacoes ?? null, (dados.respostas ?? []).map(({ pergunta, resposta }) => [pergunta, resposta])];
  return createHash('sha256').update(JSON.stringify(normalizado)).digest('hex');
}

type VersoesEsperadas = Record<string, number>;

function concluida(avaliacao: AvaliacaoTreinoIa): AvaliacaoTreinoIaConcluida {
  const { pontosFortes, problemas } = avaliacao.relatorio as unknown as { pontosFortes: string[]; problemas: ProblemaAvaliacaoIa[] };
  return {
    id: avaliacao.id, vinculoId: avaliacao.vinculoId, estado: 'relatorio', concluidaEm: avaliacao.concluidaEm.toISOString(),
    pontosFortes, problemas, propostas: avaliacao.propostas as unknown as PropostaAlteracaoIa[],
  };
}

const semRecomendacao = ({ id }: ExercicioDePrescricao) => ({ exercicioId: id });

/**
 * A IA só propõe os valores numéricos básicos. Método, grupo e teto da faixa de repetições são do
 * personal e continuam no exercício, enquanto ainda couberem no tipo e nas repetições propostas.
 */
function comOQueOPersonalDefiniu(
  proposta: ParametrosPrescricao | undefined, anterior: ExercicioDePrescricao, tipo: ExercicioDePrescricao['tipo'],
): ParametrosPrescricao | undefined {
  const { metodo, grupo, repeticoesMax } = anterior.recomendacao ?? {};
  const porTempo = tipo === 'cardio' || tipo === 'hold';
  const metodoCabe = metodo !== undefined && !porTempo && (metodo === 'rest_pause' || tipo === 'reps_load');
  const repeticoes = proposta?.repeticoes;
  const tetoCabe = repeticoesMax !== undefined && !porTempo && repeticoes !== undefined && repeticoesMax > repeticoes;
  const valores: ParametrosPrescricao = {
    ...proposta, ...(tetoCabe ? { repeticoesMax } : {}), ...(metodoCabe ? { metodo } : {}), ...(grupo !== undefined ? { grupo } : {}),
  };
  return Object.keys(valores).length ? valores : undefined;
}

/** Grupo que ficou com um exercício só (o vizinho saiu da ficha) deixa de ser grupo: a publicação o recusaria. */
function semGrupoDeUmSo(exercicios: ExercicioDePrescricao[]): ExercicioDePrescricao[] {
  return exercicios.map((item, indice) => {
    const grupo = item.recomendacao?.grupo;
    if (grupo === undefined || exercicios[indice - 1]?.recomendacao?.grupo === grupo || exercicios[indice + 1]?.recomendacao?.grupo === grupo) return item;
    const { grupo: _solto, ...resto } = item.recomendacao!;
    const { recomendacao: _antiga, ...semRecomendacaoAntiga } = item;
    return Object.keys(resto).length ? { ...item, recomendacao: resto } : semRecomendacaoAntiga;
  });
}

/** O conteúdo da ficha vigente com UMA proposta aplicada; tudo o mais (ordem, recomendações, instruções) fica como está. */
export function conteudoComProposta(vigente: PrescricaoRecebida, proposta: PropostaAlteracaoIa): ConteudoFicha {
  const alvo = proposta.exercicio?.id;
  if (alvo && !vigente.exercicios.some(({ id }) => id === alvo)) throw new FichaMudouError();
  if (proposta.novoExercicio && vigente.exercicios.some(({ id }) => id === proposta.novoExercicio!.id)) throw new FichaMudouError();
  const novo: ExercicioDePrescricao | undefined = proposta.novoExercicio
    ? { ...proposta.novoExercicio, ...(proposta.recomendacao ? { recomendacao: proposta.recomendacao } : {}) } : undefined;
  let exercicios = vigente.exercicios;
  if (proposta.tipo === 'remover') exercicios = exercicios.filter(({ id }) => id !== alvo);
  if (proposta.tipo === 'ajustar') exercicios = exercicios.map((item) => item.id === alvo ? { ...item, recomendacao: comOQueOPersonalDefiniu(proposta.recomendacao, item, item.tipo) } : item);
  if (proposta.tipo === 'substituir') exercicios = exercicios.map((item) => item.id === alvo ? { ...novo!, recomendacao: comOQueOPersonalDefiniu(novo!.recomendacao, item, novo!.tipo) } : item);
  if (proposta.tipo === 'adicionar') exercicios = [...exercicios, novo!];
  exercicios = semGrupoDeUmSo(exercicios);
  return {
    nome: vigente.nome,
    exercicioIds: exercicios.map(({ id }) => id),
    recomendacoes: exercicios.flatMap((item) => item.recomendacao ? [{ ...semRecomendacao(item), ...item.recomendacao }] : []),
    detalhesExercicios: exercicios.flatMap((item) => item.instrucoes ? [{ ...semRecomendacao(item), instrucoes: item.instrucoes }] : []),
  };
}

/**
 * Avaliação de treino com IA de um aluno (#136). O resultado é um RELATÓRIO em três partes (pontos
 * fortes, problemas e propostas de alteração) devolvido ao personal. Nenhuma ficha muda na
 * avaliação: cada proposta espera a decisão do personal, e só a aprovada publica nova versão da
 * ficha, em nome dele e pelas regras de prescrição.
 *
 * O crédito segue a Geração de treino com IA (#135): gate do vínculo, reserva, chamada da IA e,
 * numa única transação, confirmação do crédito e gravação do relatório. Pergunta por informação
 * insuficiente e falha não consomem; relatório só é entregue com o crédito CONFIRMADO.
 */
@Injectable()
export class AvaliacaoTreinoIaService {
  private readonly logger = new Logger(AvaliacaoTreinoIaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly vinculos: VinculoAcompanhamentoPolicy,
    private readonly cota: CotaProfissionalIaService,
    private readonly prescricoes: PrescricoesService,
    @Inject(PROVEDOR_IA_TREINO) private readonly provedor: ProvedorIaTreino,
    @Inject(TEMPO_LIMITE_IA) private readonly tempoLimiteMs: number,
  ) {}

  async avaliar(personalId: string, dados: AvaliarTreinoIa): Promise<ResultadoAvaliacaoTreinoIa> {
    const impressao = impressaoDoPedido(dados);
    // Gate e leitura na mesma transação: a IA só recebe o que valia quando o vínculo foi autorizado.
    const lido = await this.prisma.$transaction(async (tx) => {
      const par = await this.vinculos.exigirAcompanhamentoDoPersonal(tx, personalId, dados.vinculoId, 'atendimento');
      const gravada = await tx.avaliacaoTreinoIa.findUnique({ where: { id: dados.id } });
      if (gravada) return { existente: gravada, pedido: null, fichas: [] };
      const { contexto, fichas } = await contextoComFichas(tx, dados.vinculoId, par);
      const pedido: PedidoAvaliacaoTreinoIa = {
        preferencias: {
          ...(dados.orientacoes ? { orientacoes: dados.orientacoes } : {}),
          respostas: (dados.respostas ?? []).map(({ pergunta, resposta }) => ({ pergunta, resposta })),
        },
        contexto,
        catalogo: await catalogoParaIa(tx, personalId),
        maximoPerguntas: Math.max(0, MAXIMO_RESPOSTAS_DO_PEDIDO - (dados.respostas?.length ?? 0)),
      };
      return { existente: null, pedido, fichas };
    }, { isolationLevel: 'ReadCommitted' });

    if (lido.existente) return this.repetir(personalId, lido.existente, impressao);
    // Sem ficha vigente não há o que avaliar: recusa antes de reservar crédito ou chamar a IA.
    if (!lido.fichas.length) throw erro(409, 'AVALIACAO_IA_SEM_FICHA');

    // Um pedido igual concluiu entre a leitura acima e a reserva: entrega o relatório dele.
    const jaConcluida = await this.reservarCredito(personalId, dados, impressao);
    if (jaConcluida) return this.repetir(personalId, jaConcluida, impressao);

    const resposta = await this.chamarIa(personalId, dados, lido.pedido, lido.fichas);
    if ('perguntas' in resposta) {
      await this.cota.liberar(personalId, dados.id, 'INFORMACAO_INSUFICIENTE');
      return { id: dados.id, estado: 'perguntas', perguntas: resposta.perguntas };
    }
    return this.concluir(personalId, dados, impressao, resposta.relatorio, lido.fichas);
  }

  /** Reserva o crédito do pedido. Volta sem nada com a reserva feita, ou com o relatório do pedido já concluído antes. */
  private async reservarCredito(personalId: string, dados: AvaliarTreinoIa, impressao: string): Promise<AvaliacaoTreinoIa | null> {
    const reserva = await this.cota.reservar({ userId: personalId, chave: dados.id, operacao: OPERACAO });
    if (reserva.resultado === 'reservada') return null;
    if (reserva.resultado === 'recusada') {
      throw erro(403, reserva.motivo === 'sem-credito' ? 'COTA_IA_SEM_CREDITO' : 'COTA_IA_SEM_ASSINATURA_VIGENTE');
    }
    if (reserva.resultado === 'em-andamento') throw erro(409, 'AVALIACAO_IA_EM_ANDAMENTO');
    if (reserva.resultado === 'ja-concluida') {
      const gravada = await this.prisma.avaliacaoTreinoIa.findUnique({ where: { id: dados.id } });
      if (gravada?.personalId === personalId && gravada.impressao === impressao) return gravada;
    }
    // Chave de outra operação (por exemplo, de uma geração), ou concluída sem relatório deste pedido.
    throw erro(409, 'AVALIACAO_IA_ID_REUTILIZADO');
  }

  /** Chama o provedor e valida a saída. Qualquer falha libera a reserva: falha não consome crédito. */
  private async chamarIa(
    personalId: string, dados: AvaliarTreinoIa, pedido: PedidoAvaliacaoTreinoIa, fichas: FichaAvaliada[],
  ): Promise<{ relatorio: RelatorioAvaliacaoIa } | { perguntas: string[] }> {
    try {
      const resposta = await comTempoLimite(this.provedor.avaliarTreino(pedido), this.tempoLimiteMs);
      return resposta.tipo === 'concluida'
        ? { relatorio: relatorioValido(resposta.resultado, pedido.contexto.fichas, fichas, pedido.catalogo) }
        : { perguntas: perguntasValidas(resposta.perguntas, pedido.maximoPerguntas) };
    } catch (falha) {
      await this.cota.liberar(personalId, dados.id, 'FALHA');
      // O motivo fica no log do servidor; o personal recebe só o código, sem detalhe do provedor.
      this.logger.warn(`Avaliação de treino com IA falhou: ${falha instanceof Error ? falha.message : String(falha)}`);
      if (falha instanceof PedidoIaGrandeDemaisError) throw erro(422, 'IA_PEDIDO_GRANDE_DEMAIS');
      throw erro(503, 'IA_INDISPONIVEL');
    }
  }

  /** Confirma o crédito e grava o relatório juntos: sem um, o outro não fica. */
  private async concluir(personalId: string, dados: AvaliarTreinoIa, impressao: string, relatorio: RelatorioAvaliacaoIa, fichas: FichaAvaliada[]) {
    const { propostas, ...partes } = relatorio;
    const versoes: VersoesEsperadas = Object.fromEntries(fichas.map(({ prescricaoId, versao }) => [prescricaoId, versao]));
    try {
      const gravada = await this.prisma.$transaction(async (tx) => {
        const { resultado } = await this.cota.confirmarVigente(tx, personalId, dados.id);
        if (resultado !== 'confirmada') throw new ReservaPerdidaError(resultado);
        return tx.avaliacaoTreinoIa.create({ data: {
          id: dados.id, personalId, vinculoId: dados.vinculoId, impressao,
          relatorio: partes as object, propostas: propostas as object[], fichas: versoes,
        } });
      }, { isolationLevel: 'ReadCommitted' });
      return concluida(gravada);
    } catch (falha) {
      // Nada foi gravado nem consumido. Devolve a reserva para a nova tentativa não esperar a validade.
      await this.cota.liberar(personalId, dados.id, 'FALHA').catch((erroAoLiberar: unknown) => {
        this.logger.error(`Reserva da avaliação ${dados.id} não foi liberada: ${String(erroAoLiberar)}`);
      });
      // O id é chave da tabela inteira, e a reserva é por conta: outro personal concluiu com o mesmo id neste intervalo.
      if (falha instanceof Prisma.PrismaClientKnownRequestError && falha.code === 'P2002') throw erro(409, 'AVALIACAO_IA_ID_REUTILIZADO');
      if (!(falha instanceof ReservaPerdidaError)) throw falha;
      this.logger.warn(`Avaliação ${dados.id} concluiu com a reserva em "${falha.message}": nada consumido nem entregue.`);
      throw erro(503, 'IA_INDISPONIVEL');
    }
  }

  /** Entrega o relatório já gravado deste pedido. Nunca confirma nada: só entrega com o crédito já consumido. */
  private async repetir(personalId: string, gravada: AvaliacaoTreinoIa, impressao: string): Promise<AvaliacaoTreinoIaConcluida> {
    if (gravada.personalId !== personalId || gravada.impressao !== impressao) throw erro(409, 'AVALIACAO_IA_ID_REUTILIZADO');
    if (!await this.cota.consumido(personalId, gravada.id, OPERACAO)) {
      this.logger.error(`Avaliação ${gravada.id} gravada sem crédito confirmado.`);
      throw erro(409, 'AVALIACAO_IA_ID_REUTILIZADO');
    }
    return concluida(gravada);
  }

  /** Avaliações concluídas mais recentes do vínculo, com a decisão de cada proposta. Só as de crédito CONFIRMADO. */
  recentes(personalId: string, vinculoId: string): Promise<AvaliacaoTreinoIaConcluida[]> {
    return this.prisma.$transaction(async (tx) => {
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, personalId, vinculoId, 'consulta');
      const pagas = await tx.$queryRaw<{ id: string }[]>`
        SELECT a.id FROM avaliacoes_treino_ia a
        JOIN usos_cota_profissional_ia u ON u.user_id = a.personal_id AND u.chave_idempotencia = a.id
        WHERE a.vinculo_id = ${vinculoId} AND a.personal_id = ${personalId}
          AND u.estado = 'CONFIRMADO' AND u.operacao = 'AVALIACAO_TREINO'
        ORDER BY a.concluida_em DESC, a.id ASC LIMIT ${MAXIMO_AVALIACOES_RECENTES}`;
      const avaliacoes = await tx.avaliacaoTreinoIa.findMany({
        where: { id: { in: pagas.map(({ id }) => id) } }, orderBy: [{ concluidaEm: 'desc' }, { id: 'asc' }],
      });
      return avaliacoes.map(concluida);
    }, { isolationLevel: 'ReadCommitted' });
  }

  /**
   * Registra a decisão do personal sobre UMA proposta. Aprovar publica a nova versão da ficha e
   * grava a decisão na mesma transação; rejeitar só grava a decisão. As demais propostas e fichas
   * não são tocadas. Repetir a mesma decisão devolve o estado atual, sem publicar de novo.
   */
  decidir(personalId: string, id: string, numero: number, { decisao }: DecidirPropostaAlteracaoIa): Promise<AvaliacaoTreinoIaConcluida> {
    const estado = decisao === 'aprovar' ? 'aprovada' : 'rejeitada';
    return this.prisma.$transaction(async (tx) => {
      // A linha travada põe em fila as decisões da mesma avaliação.
      const [travada] = await tx.$queryRaw<{ id: string }[]>`
        SELECT a.id FROM avaliacoes_treino_ia a
        JOIN usos_cota_profissional_ia u ON u.user_id = a.personal_id AND u.chave_idempotencia = a.id
        WHERE a.id = ${id} AND a.personal_id = ${personalId} AND u.estado = 'CONFIRMADO' AND u.operacao = 'AVALIACAO_TREINO'
        FOR UPDATE OF a`;
      if (!travada) throw new NotFoundException('Avaliação não encontrada.');
      const avaliacao = await tx.avaliacaoTreinoIa.findUniqueOrThrow({ where: { id } });
      await this.vinculos.exigirAcompanhamentoDoPersonal(tx, personalId, avaliacao.vinculoId, decisao === 'aprovar' ? 'atendimento' : 'consulta');
      const propostas = avaliacao.propostas as unknown as PropostaAlteracaoIa[];
      const proposta = propostas.find((item) => item.numero === numero);
      if (!proposta) throw new NotFoundException('Proposta não encontrada.');
      if (proposta.estado === estado) return concluida(avaliacao);
      if (proposta.estado !== 'pendente') throw erro(409, 'PROPOSTA_IA_JA_DECIDIDA');

      const versoes = { ...(avaliacao.fichas as VersoesEsperadas) };
      if (decisao === 'aprovar') versoes[proposta.prescricaoId] = await this.aplicar(tx, personalId, proposta, versoes[proposta.prescricaoId]);
      const decididas = propostas.map((item) => item.numero === numero ? { ...item, estado, decididaEm: new Date().toISOString() } : item);
      return concluida(await tx.avaliacaoTreinoIa.update({ where: { id }, data: { propostas: decididas as object[], fichas: versoes } }));
    }, { isolationLevel: 'ReadCommitted' });
  }

  /** Publica a versão da ficha com a proposta aplicada e devolve o número dela. A ficha tem de estar na versão esperada. */
  private async aplicar(tx: Prisma.TransactionClient, personalId: string, proposta: PropostaAlteracaoIa, versaoEsperada: number): Promise<number> {
    try {
      const ficha = await this.prescricoes.publicarVersaoNaTransacao(
        tx, personalId, proposta.prescricaoId, versaoEsperada, (vigente) => conteudoComProposta(vigente, proposta),
      );
      return ficha.versao;
    } catch (falha) {
      // Mudou por fora, foi retirada ou saiu do vínculo: a proposta nunca é aplicada por cima.
      if (falha instanceof FichaMudouError || falha instanceof NotFoundException) throw erro(409, 'FICHA_ALTERADA_DESDE_A_AVALIACAO');
      // As regras de publicação recusaram: o exercício proposto saiu do catálogo do personal.
      if (falha instanceof BadRequestException) throw erro(409, 'PROPOSTA_IA_NAO_APLICAVEL');
      throw falha;
    }
  }
}
