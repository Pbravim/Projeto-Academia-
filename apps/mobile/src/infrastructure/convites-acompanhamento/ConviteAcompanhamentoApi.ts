import type {
  AceiteConviteAcompanhamento,
  ConsultaConviteAcompanhamento,
  EntregaConviteAcompanhamento,
} from '@academia/contracts';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';

export class ConviteAcompanhamentoApi {
  constructor(
    private readonly baseUrl: string,
    private readonly getAccessToken: () => Promise<string>,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  enviar(email: string) {
    return this.post<EntregaConviteAcompanhamento>('', { email });
  }

  consultar(token: string) {
    return this.post<ConsultaConviteAcompanhamento>('/consultar', { token });
  }

  aceitar(token: string) {
    return this.post<AceiteConviteAcompanhamento>('/aceitar', { token });
  }

  private async post<T>(path: string, body: object): Promise<T> {
    const response = await this.fetchFn(`${this.baseUrl}/convites-acompanhamento${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await this.getAccessToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (response.status === 401) throw new NotAuthenticatedError();
    if (!response.ok) throw new ConviteAcompanhamentoApiError(response.status);
    return await response.json() as T;
  }
}

export class ConviteAcompanhamentoApiError extends Error {
  constructor(readonly status: number) {
    super('Convite de acompanhamento indisponível');
  }
}
