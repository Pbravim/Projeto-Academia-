import type { CodigoAcompanhamentoSomenteLeitura } from '@academia/contracts';
import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { acessoDaAssinaturaDoVinculo, atendimentoSuspenso } from './acesso-assinatura';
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
 * Gate do lado do aluno para o que gera trabalho ou conteúdo novo para o personal: aplicar dia de
 * proposta, compartilhar sessões e aprovar canal de peça. São as mesmas duas condições que deixam
 * a conversa só para leitura. O que é do próprio aluno (registrar sessão, arquivar ficha, revogar o
 * que já concedeu) não passa por aqui.
 *
 * Chame depois de confirmar que o vínculo é ativo e do aluno, na transação da operação.
 */
export async function exigirAcompanhamentoAtivoParaAluno(db: Leitor, vinculoId: string): Promise<void> {
  if (await vinculoEmConsultaPorReducao(db, vinculoId)) throw new AcompanhamentoSomenteLeituraException();
  if (atendimentoSuspenso(await acessoDaAssinaturaDoVinculo(db, vinculoId))) throw new AcompanhamentoSomenteLeituraException();
}
