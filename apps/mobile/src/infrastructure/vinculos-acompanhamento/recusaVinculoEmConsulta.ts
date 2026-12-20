import type { CodigoVinculoEmConsulta } from '@academia/contracts';

/** Só o código que o app sabe explicar; corpo ausente ou ilegível é uma recusa sem código. */
export async function codigoDaRecusa(response: Response): Promise<CodigoVinculoEmConsulta | undefined> {
  try {
    const { code } = await response.json() as { code?: unknown };
    return code === 'VINCULO_EM_CONSULTA' ? code : undefined;
  } catch {
    return undefined;
  }
}

/** Erro de API que guarda o código da recusa: as APIs de ficha, peça e avaliação o preenchem no 403. */
export class RecusaApiError extends Error {
  constructor(mensagem: string, readonly status: number, readonly code?: CodigoVinculoEmConsulta) {
    super(mensagem);
  }
}

/** O servidor recusou porque o vínculo está em Modo de consulta pela redução do limite de alunos ativos (#111). */
export function vinculoEmConsulta(erro: unknown): boolean {
  return erro instanceof RecusaApiError && erro.code === 'VINCULO_EM_CONSULTA';
}
