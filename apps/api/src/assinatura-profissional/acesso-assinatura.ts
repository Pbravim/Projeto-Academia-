import type { CodigoSuspensaoAssinaturaProfissional } from '@academia/contracts';
import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { type AcessoAssinatura, acessoDaAssinatura, type VigenciaAssinatura } from './projecao-assinatura';
import { type TransicaoPiloto, transicaoPilotoDaConta, transicaoPilotoDoVinculo } from './transicao-piloto';

/**
 * Leitura da assinatura para os gates das operações. É uma função livre, sobre o cliente que o
 * chamador já tem (a transação da operação ou o Prisma), porque os módulos de convite, chat e
 * piloto ficam ABAIXO do módulo da assinatura no grafo de dependências — injetar o serviço da
 * assinatura neles fecharia um ciclo.
 */
type Leitor = Pick<Prisma.TransactionClient, '$queryRaw'>;

const MENSAGENS: Record<CodigoSuspensaoAssinaturaProfissional, string> = {
  ASSINATURA_EM_CONSULTA:
    'A assinatura profissional venceu e o prazo de tolerância terminou. A área profissional está em modo de consulta até a renovação.',
  ASSINATURA_EXIGE_RENOVACAO: 'A assinatura profissional venceu. Novos vínculos exigem a renovação.',
};

/** Mesmos códigos na transição do piloto (#112): o participante nunca assinou, então o texto fala em contratar. */
const MENSAGENS_TRANSICAO_PILOTO: Record<CodigoSuspensaoAssinaturaProfissional, string> = {
  ASSINATURA_EM_CONSULTA:
    'O prazo de transição do piloto terminou. A área profissional está em modo de consulta até a contratação da Assinatura profissional.',
  ASSINATURA_EXIGE_RENOVACAO: 'O piloto foi encerrado com o lançamento público. Novos vínculos exigem a contratação da Assinatura profissional.',
};

/** Erro tipado das operações suspensas pela assinatura: 403 com `code` estável para o app. */
export class AssinaturaSuspensaException extends ForbiddenException {
  constructor(readonly code: CodigoSuspensaoAssinaturaProfissional, transicaoPiloto = false) {
    super({ statusCode: 403, code, message: (transicaoPiloto ? MENSAGENS_TRANSICAO_PILOTO : MENSAGENS)[code] });
  }
}

/** A linha traz o relógio do BANCO, a mesma fonte dos demais prazos dos gates (convite, espera, remoção). */
export type AssinaturaLida = VigenciaAssinatura & { agora: Date };

/** Sem linha de assinatura não há prazo a contar; com ela, vale o relógio lido na mesma consulta. */
function acessoLido(assinatura: AssinaturaLida | undefined): AcessoAssinatura {
  return assinatura ? acessoDaAssinatura(assinatura, assinatura.agora) : 'sem-assinatura';
}

/** Acesso lido e a sua origem: a própria assinatura ou a transição do piloto (#112). */
export interface AcessoComOrigem { acesso: AcessoAssinatura; transicaoPiloto: boolean }

/**
 * Quem nunca teve assinatura só é restringido pela transição do piloto, a partir do lançamento
 * público. Sem data de lançamento configurada a transição nem é consultada e nada muda.
 */
async function comTransicaoDoPiloto(acesso: AcessoAssinatura, transicao: () => Promise<TransicaoPiloto | null>): Promise<AcessoComOrigem> {
  const piloto = acesso === 'sem-assinatura' ? await transicao() : null;
  return piloto ? { acesso: piloto.acesso, transicaoPiloto: true } : { acesso, transicaoPiloto: false };
}

/** Para quem precisa dizer ao PRÓPRIO personal o motivo certo: assinatura vencida ou transição do piloto. */
export async function acessoDaContaComOrigem(db: Leitor, userId: string): Promise<AcessoComOrigem> {
  const [assinatura] = await db.$queryRaw<AssinaturaLida[]>`
    SELECT vigencia_inicio AS "vigenciaInicio", vigencia_fim AS "vigenciaFim", clock_timestamp() AS agora
    FROM assinaturas_profissionais WHERE user_id = ${userId}`;
  return comTransicaoDoPiloto(acessoLido(assinatura), () => transicaoPilotoDaConta(db, userId));
}

export async function acessoDaAssinaturaDaConta(db: Leitor, userId: string): Promise<AcessoAssinatura> {
  return (await acessoDaContaComOrigem(db, userId)).acesso;
}

/** Acesso da assinatura do personal de um vínculo, para o lado do aluno (que não conhece a conta do personal). */
export async function acessoDaAssinaturaDoVinculo(db: Leitor, vinculoId: string): Promise<AcessoAssinatura> {
  const [assinatura] = await db.$queryRaw<AssinaturaLida[]>`
    SELECT a.vigencia_inicio AS "vigenciaInicio", a.vigencia_fim AS "vigenciaFim", clock_timestamp() AS agora
    FROM vinculos_acompanhamento v
    JOIN assinaturas_profissionais a ON a.user_id = v.personal_id
    WHERE v.id = ${vinculoId}`;
  return acessoDoVinculoPelaAssinatura(db, vinculoId, assinatura);
}

/** O mesmo acesso para quem já leu a assinatura na consulta do vínculo; só a transição do piloto pode consultar o banco. */
export async function acessoDoVinculoPelaAssinatura(db: Leitor, vinculoId: string, assinatura: AssinaturaLida | undefined): Promise<AcessoAssinatura> {
  return (await comTransicaoDoPiloto(acessoLido(assinatura), () => transicaoPilotoDoVinculo(db, vinculoId))).acesso;
}

/** Modo de consulta: o atendimento manual (mensagens, fichas, avaliações) fica suspenso. */
export function atendimentoSuspenso(acesso: AcessoAssinatura): boolean {
  return acesso === 'em-consulta';
}

/** Novos vínculos exigem assinatura vigente desde o primeiro dia do Prazo de tolerância. */
export function novosVinculosSuspensos(acesso: AcessoAssinatura): boolean {
  return acesso === 'em-tolerancia' || acesso === 'em-consulta';
}

export async function exigirAssinaturaParaAtender(db: Leitor, userId: string): Promise<void> {
  const { acesso, transicaoPiloto } = await acessoDaContaComOrigem(db, userId);
  if (atendimentoSuspenso(acesso)) throw new AssinaturaSuspensaException('ASSINATURA_EM_CONSULTA', transicaoPiloto);
}

export async function exigirAssinaturaParaNovosVinculos(db: Leitor, userId: string): Promise<void> {
  const { acesso, transicaoPiloto } = await acessoDaContaComOrigem(db, userId);
  if (atendimentoSuspenso(acesso)) throw new AssinaturaSuspensaException('ASSINATURA_EM_CONSULTA', transicaoPiloto);
  if (novosVinculosSuspensos(acesso)) throw new AssinaturaSuspensaException('ASSINATURA_EXIGE_RENOVACAO', transicaoPiloto);
}
