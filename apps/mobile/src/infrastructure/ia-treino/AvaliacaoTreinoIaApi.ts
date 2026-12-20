import type {
  AvaliacaoTreinoIaConcluida, AvaliarTreinoIa, DecidirPropostaAlteracaoIa, ResultadoAvaliacaoTreinoIa,
} from '@academia/contracts';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';

const ROTA = '/ia/treinos/avaliacoes';
/** Um pouco acima do tempo que o servidor espera pela IA (120 s). */
const PRAZO_AVALIACAO_MS = 150_000;
const PRAZO_CURTO_MS = 8_000;
const JSON_POST = { method: 'POST', headers: { 'Content-Type': 'application/json' } };

/** Avaliação de treino com IA (#136). O app só pede, exibe e leva a decisão do personal: a cota, os dados e a alteração da ficha são do servidor. */
export class AvaliacaoTreinoIaApi {
  constructor(
    private readonly baseUrl: string,
    private readonly getAccessToken: () => Promise<string>,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  /** Repita com o MESMO `id` para tentar de novo o mesmo pedido: ele nunca consome mais de um crédito. */
  avaliar(dados: AvaliarTreinoIa): Promise<ResultadoAvaliacaoTreinoIa> {
    return this.pedir('', PRAZO_AVALIACAO_MS, { ...JSON_POST, body: JSON.stringify(dados) });
  }

  /** Avaliações concluídas mais recentes do vínculo, para reabrir uma que já consumiu crédito. */
  recentes(vinculoId: string): Promise<AvaliacaoTreinoIaConcluida[]> {
    return this.pedir(`?vinculoId=${encodeURIComponent(vinculoId)}`, PRAZO_CURTO_MS, {});
  }

  /** Aprova ou rejeita UMA proposta. Repetir a mesma decisão não publica outra versão da ficha. */
  decidir(avaliacaoId: string, numero: number, decisao: DecidirPropostaAlteracaoIa['decisao']): Promise<AvaliacaoTreinoIaConcluida> {
    return this.pedir(`/${encodeURIComponent(avaliacaoId)}/propostas/${numero}/decisao`, PRAZO_CURTO_MS, { ...JSON_POST, body: JSON.stringify({ decisao }) });
  }

  private async pedir<T>(caminho: string, prazoMs: number, opcoes: RequestInit): Promise<T> {
    const controller = new AbortController();
    let relogio: ReturnType<typeof setTimeout> | undefined;
    const limite = new Promise<never>((_, rejeitar) => {
      relogio = setTimeout(() => {
        controller.abort();
        rejeitar(new AvaliacaoTreinoIaApiError(408));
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
    if (!response.ok) throw new AvaliacaoTreinoIaApiError(response.status, await codigo(response));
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

export class AvaliacaoTreinoIaApiError extends Error {
  constructor(readonly status: number, readonly code?: string) {
    super('Avaliação de treino com IA indisponível');
  }
}
