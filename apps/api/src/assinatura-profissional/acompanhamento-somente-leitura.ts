import type { CodigoAcompanhamentoSomenteLeitura } from '@academia/contracts';
import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { acessoDaAssinaturaDoVinculo, acessoDoVinculoPelaAssinatura, type AssinaturaLida, atendimentoSuspenso } from './acesso-assinatura';
import { vinculoEmConsultaPorReducao } from './reducao-capacidade';

type Leitor = Pick<Prisma.TransactionClient, '$queryRaw'>;

/**
 * Recusa NEUTRA para o ALUNO de um vínculo em Modo de consulta (#150). O motivo é da conta do
 * personal (limite de alunos reduzido, assinatura vencida ou transição do piloto), então nem o
 * código nem o texto o revelam.
 */
export class AcompanhamentoSomenteLeituraException extends ForbiddenException {
  readonly code: CodigoAcompanhamentoSomenteLeitura = 'ACOMPANHAMENTO_SOMENTE_LEITURA';

  constructor() {
    super({
      statusCode: 403, code: 'ACOMPANHAMENTO_SOMENTE_LEITURA',
      message: 'Este acompanhamento está disponível somente para leitura no momento.',
    });
  }
}

/**
 * O 403 acima no OpenAPI, igual em todas as rotas recusadas. Fica embutido na rota, sem DTO nomeado:
 * `test/openapi.e2e-spec.ts` fixa a lista exata de `components.schemas`.
 */
export const acompanhamentoSomenteLeituraSchema = {
  type: 'object',
  required: ['statusCode', 'code', 'message'],
  properties: {
    statusCode: { type: 'integer', enum: [403] },
    code: { type: 'string', enum: ['ACOMPANHAMENTO_SOMENTE_LEITURA'] satisfies CodigoAcompanhamentoSomenteLeitura[] },
    message: { type: 'string' },
  },
};

export const respostaSomenteLeitura = {
  schema: acompanhamentoSomenteLeituraSchema,
  description: 'Vínculo só para leitura no momento: `code` `ACOMPANHAMENTO_SOMENTE_LEITURA`, sem revelar o motivo ao aluno.',
};

/**
 * Gate do lado do aluno para o que gera trabalho ou conteúdo novo para o personal: aplicar dia de
 * proposta, compartilhar sessões, compartilhar avaliação ou foto por item, aprovar canal de peça e
 * enviar o relatório de ciclo. São as mesmas duas condições que deixam a conversa só para leitura. O
 * que é do próprio aluno (registrar sessão, arquivar ficha, revogar o que já concedeu) não passa por aqui.
 *
 * Chame depois de confirmar que o vínculo é ativo e do aluno, na transação da operação.
 */
export async function exigirAcompanhamentoAtivoParaAluno(db: Leitor, vinculoId: string): Promise<void> {
  if (await vinculoEmConsultaPorReducao(db, vinculoId)) throw new AcompanhamentoSomenteLeituraException();
  if (atendimentoSuspenso(await acessoDaAssinaturaDoVinculo(db, vinculoId))) throw new AcompanhamentoSomenteLeituraException();
}

/** O que a consulta que trava o vínculo já trouxe; vigência nula = personal que nunca assinou. */
export type SituacaoLidaDoVinculo = Partial<AssinaturaLida> & { emConsulta?: boolean };

/** O mesmo gate para quem lê a situação na própria consulta que trava o vínculo, sem nova ida ao banco. */
export async function exigirAcompanhamentoAtivoPelaSituacao(db: Leitor, vinculoId: string, situacao: SituacaoLidaDoVinculo): Promise<void> {
  if (situacao.emConsulta) throw new AcompanhamentoSomenteLeituraException();
  const { vigenciaInicio = null, vigenciaFim, agora } = situacao;
  const assinatura = vigenciaFim && agora ? { vigenciaInicio, vigenciaFim, agora } : undefined;
  if (atendimentoSuspenso(await acessoDoVinculoPelaAssinatura(db, vinculoId, assinatura))) throw new AcompanhamentoSomenteLeituraException();
}
