import type { CodigoTreino, TreinoCompartilhado } from '@academia/contracts';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';

const PRAZO_MS = 8_000;

export class CodigosTreinoApiError extends Error {
  constructor(readonly status: number) {
    super('Código de treino indisponível');
  }
}

export class CodigosTreinoApi {
  constructor(
    private readonly baseUrl: string,
    private readonly getAccessToken: () => Promise<string>,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  /** `documento` é o JSON do arquivo de exportação, já serializado. */
  gerar(documento: string) {
    return this.request('', 'POST', async (r) => await r.json() as CodigoTreino, documento);
  }

  listar() {
    return this.request('', 'GET', async (r) => await r.json() as CodigoTreino[]);
  }

  abrir(codigo: string) {
    return this.request(`/${encodeURIComponent(codigo)}`, 'GET', async (r) => await r.json() as TreinoCompartilhado);
  }

  cancelar(codigo: string) {
    return this.request(`/${encodeURIComponent(codigo)}`, 'DELETE', async () => undefined);
  }

  private async request<T>(path: string, method: 'GET' | 'POST' | 'DELETE', ler: (r: Response) => Promise<T>, body?: string): Promise<T> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limite = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new CodigosTreinoApiError(408));
      }, PRAZO_MS);
    });
    const enviar = async () => {
      const authorization = `Bearer ${await this.getAccessToken()}`;
      if (controller.signal.aborted) throw new CodigosTreinoApiError(408);
      const response = await this.fetchFn(`${this.baseUrl}/codigos-treino${path}`, {
        method,
        headers: { Authorization: authorization, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body,
        signal: controller.signal,
      });
      if (response.status === 401) throw new NotAuthenticatedError();
      if (!response.ok) throw new CodigosTreinoApiError(response.status);
      return ler(response);
    };
    try {
      return await Promise.race([enviar(), limite]);
    } finally {
      clearTimeout(timer);
    }
  }
}

export type CodigosTreinoClient = Pick<CodigosTreinoApi, 'gerar' | 'listar' | 'abrir' | 'cancelar'>;
