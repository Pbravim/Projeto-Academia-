import type { CodigoAcompanhamentoSomenteLeitura, CodigoVinculoEmConsulta } from '@academia/contracts';

/** Códigos de recusa (403) que o app sabe explicar: o do personal e o neutro que o aluno recebe. */
export type CodigoRecusa = CodigoVinculoEmConsulta | CodigoAcompanhamentoSomenteLeitura;

/** Só o código que o app sabe explicar; corpo ausente ou ilegível é uma recusa sem código. */
export async function codigoDaRecusa(response: Response): Promise<CodigoRecusa | undefined> {
  try {
    const { code } = await response.json() as { code?: unknown };
    return code === 'VINCULO_EM_CONSULTA' || code === 'ACOMPANHAMENTO_SOMENTE_LEITURA' ? code : undefined;
  } catch {
    return undefined;
  }
}

/** Erro de API que guarda o código da recusa: as APIs de ficha, peça e avaliação o preenchem no 403. */
export class RecusaApiError extends Error {
  constructor(mensagem: string, readonly status: number, readonly code?: CodigoRecusa) {
    super(mensagem);
  }
}

/** O servidor recusou porque o vínculo está em Modo de consulta pela redução do limite de alunos ativos (#111). */
export function vinculoEmConsulta(erro: unknown): boolean {
  return erro instanceof RecusaApiError && erro.code === 'VINCULO_EM_CONSULTA';
}

/**
 * O servidor recusou a ação do ALUNO porque o acompanhamento está só para leitura (#150). O motivo é
 * da conta do personal e não chega ao aluno; o app só diz que a ação está indisponível no momento.
 */
export function acompanhamentoSomenteLeitura(erro: unknown): boolean {
  return erro instanceof Error && (erro as { code?: unknown }).code === 'ACOMPANHAMENTO_SOMENTE_LEITURA';
}
