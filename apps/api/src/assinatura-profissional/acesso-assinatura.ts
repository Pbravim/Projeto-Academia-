import type { CodigoSuspensaoAssinaturaProfissional } from '@academia/contracts';
import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { type AcessoAssinatura, acessoDaAssinatura, type VigenciaAssinatura } from './projecao-assinatura';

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

/** Erro tipado das operações suspensas pela assinatura: 403 com `code` estável para o app. */
export class AssinaturaSuspensaException extends ForbiddenException {
  constructor(readonly code: CodigoSuspensaoAssinaturaProfissional) {
    super({ statusCode: 403, code, message: MENSAGENS[code] });
  }
}

export async function acessoDaAssinaturaDaConta(db: Leitor, userId: string, agora: Date = new Date()): Promise<AcessoAssinatura> {
  const [assinatura] = await db.$queryRaw<VigenciaAssinatura[]>`
    SELECT vigencia_inicio AS "vigenciaInicio", vigencia_fim AS "vigenciaFim"
    FROM assinaturas_profissionais WHERE user_id = ${userId}`;
  return acessoDaAssinatura(assinatura, agora);
}

/** Acesso da assinatura do personal de um vínculo, para o lado do aluno (que não conhece a conta do personal). */
export async function acessoDaAssinaturaDoVinculo(db: Leitor, vinculoId: string, agora: Date = new Date()): Promise<AcessoAssinatura> {
  const [assinatura] = await db.$queryRaw<VigenciaAssinatura[]>`
    SELECT a.vigencia_inicio AS "vigenciaInicio", a.vigencia_fim AS "vigenciaFim"
    FROM vinculos_acompanhamento v
    JOIN assinaturas_profissionais a ON a.user_id = v.personal_id
    WHERE v.id = ${vinculoId}`;
  return acessoDaAssinatura(assinatura, agora);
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
  if (atendimentoSuspenso(await acessoDaAssinaturaDaConta(db, userId))) {
    throw new AssinaturaSuspensaException('ASSINATURA_EM_CONSULTA');
  }
}

export async function exigirAssinaturaParaNovosVinculos(db: Leitor, userId: string): Promise<void> {
  const acesso = await acessoDaAssinaturaDaConta(db, userId);
  if (atendimentoSuspenso(acesso)) throw new AssinaturaSuspensaException('ASSINATURA_EM_CONSULTA');
  if (novosVinculosSuspensos(acesso)) throw new AssinaturaSuspensaException('ASSINATURA_EXIGE_RENOVACAO');
}
