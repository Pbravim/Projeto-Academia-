import type { AcessoAssinaturaProfissional } from '@academia/contracts';
import type { Prisma } from '@prisma/client';

import { fimDaTolerancia } from './projecao-assinatura';

/**
 * Transição do piloto para a oferta pública (#112). A partir da data do lançamento público, o
 * participante do piloto que ainda não contratou a Assinatura profissional entra no MESMO Prazo
 * de tolerância da assinatura vencida, contado do lançamento: atende manualmente os alunos já
 * ativos e, ao fim do prazo, a área profissional fica em Modo de consulta até a contratação.
 *
 * O estado é DERIVADO (data do lançamento + relógio + liberação ativa do piloto): nada é gravado,
 * então adiar ou retirar a data desfaz a transição sem migração de dados.
 */
export const VARIAVEL_LANCAMENTO_PUBLICO = 'LANCAMENTO_PUBLICO_EM';

/** Instante ISO 8601 com hora e fuso explícitos: uma data sem fuso mudaria de dia conforme o servidor. */
const INSTANTE_ISO = /^(\d{4}-\d{2}-\d{2})T(\d{2}):\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * O `Date` aceita dia e hora que não existem e ROLA para o instante seguinte (30 de fevereiro
 * vira 2 de março; 24:00 vira o dia seguinte). Aqui só passa o que existe no calendário.
 */
function instanteDoCalendario(texto: string): Date | null {
  const partes = INSTANTE_ISO.exec(texto);
  if (!partes) return null;
  const [, dia, hora] = partes;
  const meiaNoite = new Date(`${dia}T00:00:00Z`);
  const diaExiste = !Number.isNaN(meiaNoite.getTime()) && meiaNoite.toISOString().startsWith(dia);
  if (!diaExiste || Number(hora) > 23) return null;
  const instante = new Date(texto);
  return Number.isNaN(instante.getTime()) ? null : instante;
}

/**
 * Data do lançamento público, lida da configuração do servidor. Ausente ou vazia: não há
 * lançamento e o piloto continua como está. Valor ilegível é erro — ignorá-lo em silêncio
 * manteria o piloto aberto sem que ninguém percebesse.
 */
export function lancamentoPublicoDoAmbiente(valor: string | undefined = process.env[VARIAVEL_LANCAMENTO_PUBLICO]): Date | null {
  const texto = valor?.trim();
  if (!texto) return null;
  const instante = instanteDoCalendario(texto);
  if (!instante) {
    throw new Error(`${VARIAVEL_LANCAMENTO_PUBLICO} deve ser um instante ISO 8601 que exista no calendário, com hora e fuso, como 2027-05-03T12:00:00-03:00.`);
  }
  return instante;
}

export interface TransicaoPiloto {
  acesso: Exclude<AcessoAssinaturaProfissional, 'vigente'>;
  /** Data-limite para contratar: o lançamento mais o Prazo de tolerância da oferta. */
  toleranciaFim: Date;
}

/** Estado do participante do piloto SEM assinatura; `null` enquanto não há lançamento. */
export function transicaoDoPiloto(lancamento: Date | null, agora: Date): TransicaoPiloto | null {
  if (!lancamento || agora < lancamento) return null;
  const toleranciaFim = fimDaTolerancia(lancamento);
  return { acesso: agora < toleranciaFim ? 'em-tolerancia' : 'em-consulta', toleranciaFim };
}

type Leitor = Pick<Prisma.TransactionClient, '$queryRaw'>;
/** Participante do piloto = conta com liberação ativa; o relógio é o do BANCO, como nos demais prazos dos gates. */
interface Participacao { participante: boolean; agora: Date }

function transicaoLida(lancamento: Date, participacao: Participacao | undefined, relogio?: Date): TransicaoPiloto | null {
  if (!participacao?.participante) return null;
  return transicaoDoPiloto(lancamento, relogio ?? participacao.agora);
}

/**
 * Transição da conta, para quem NÃO tem assinatura (o chamador decide isso antes). Sem data de
 * lançamento configurada não consulta o banco. `relogio` substitui o do banco para quem já tem
 * o instante da própria consulta.
 */
export async function transicaoPilotoDaConta(db: Leitor, userId: string, relogio?: Date): Promise<TransicaoPiloto | null> {
  const lancamento = lancamentoPublicoDoAmbiente();
  if (!lancamento) return null;
  const [participacao] = await db.$queryRaw<Participacao[]>`
    SELECT clock_timestamp() AS agora, EXISTS (
      SELECT 1 FROM liberacoes_piloto_profissional l WHERE l.user_id = ${userId} AND l.revogado_em IS NULL
    ) AS participante`;
  return transicaoLida(lancamento, participacao, relogio);
}

/** Transição do personal de um vínculo, para o lado do aluno (que não conhece a conta do personal). */
export async function transicaoPilotoDoVinculo(db: Leitor, vinculoId: string): Promise<TransicaoPiloto | null> {
  const lancamento = lancamentoPublicoDoAmbiente();
  if (!lancamento) return null;
  const [participacao] = await db.$queryRaw<Participacao[]>`
    SELECT clock_timestamp() AS agora, EXISTS (
      SELECT 1 FROM vinculos_acompanhamento v
      JOIN liberacoes_piloto_profissional l ON l.user_id = v.personal_id
      WHERE v.id = ${vinculoId} AND l.revogado_em IS NULL
    ) AS participante`;
  return transicaoLida(lancamento, participacao);
}
