import type { GeracaoTreinoIaConcluida, GerarTreinoIa, ResultadoGeracaoTreinoIa } from '@academia/contracts';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';

const ROTA = '/ia/treinos/geracoes';
/** Um pouco acima do tempo que o servidor espera pela IA (120 s). */
const PRAZO_GERACAO_MS = 150_000;
const PRAZO_CONSULTA_MS = 8_000;

/** Geração de treino com IA (#135). O app só pede e exibe: a cota, os dados e a proposta são do servidor. */
export class GeracaoTreinoIaApi {
  constructor(
    private readonly baseUrl: string,
    private readonly getAccessToken: () => Promise<string>,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  /** Repita com o MESMO `id` para tentar de novo o mesmo pedido: ele nunca consome mais de um crédito. */
  gerar(dados: GerarTreinoIa): Promise<ResultadoGeracaoTreinoIa> {
    return this.pedir('', PRAZO_GERACAO_MS, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dados) });
  }

  /** Propostas concluídas mais recentes do vínculo, para reabrir uma que já consumiu crédito. */
  recentes(vinculoId: string): Promise<GeracaoTreinoIaConcluida[]> {
    return this.pedir(`?vinculoId=${encodeURIComponent(vinculoId)}`, PRAZO_CONSULTA_MS, {});
  }

  private async pedir<T>(caminho: string, prazoMs: number, opcoes: RequestInit): Promise<T> {
    const controller = new AbortController();
    let relogio: ReturnType<typeof setTimeout> | undefined;
    const limite = new Promise<never>((_, rejeitar) => {
      relogio = setTimeout(() => {
        controller.abort();
        rejeitar(new GeracaoTreinoIaApiError(408));
      }, prazoMs);
    });
    try {
      return await Promise.race([this.enviar<T>(caminho, opcoes, controller.signal), limite]);
    } finally {
      clearTimeout(relogio);
    }
  }

  private async enviar<T>(caminho: string, opcoes: RequestInit, signal: AbortSignal): Promise<T> {
    const authorization = `Bearer ${await this.getAccessToken()}`;
    const response = await this.fetchFn(`${this.baseUrl}${ROTA}${caminho}`, {
      ...opcoes, headers: { ...opcoes.headers, Authorization: authorization }, signal,
    });
    if (response.status === 401) throw new NotAuthenticatedError();
    if (!response.ok) throw new GeracaoTreinoIaApiError(response.status, await codigo(response));
    return await response.json() as T;
  }
}

/** Corpo ausente ou ilegível é uma recusa sem código. */
async function codigo(response: Response): Promise<string | undefined> {
  try {
    const { code } = await response.json() as { code?: unknown };
    return typeof code === 'string' ? code : undefined;
  } catch {
    return undefined;
  }
}

export class GeracaoTreinoIaApiError extends Error {
  constructor(readonly status: number, readonly code?: string) {
    super('Geração de treino com IA indisponível');
  }
}
