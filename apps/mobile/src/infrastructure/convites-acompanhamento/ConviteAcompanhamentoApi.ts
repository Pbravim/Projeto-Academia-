import type {
  AceitarConviteAcompanhamento,
  AceiteConviteAcompanhamento,
  AvisoContaAcompanhamento,
  ConsultaConviteAcompanhamento,
  ConsultaPilotoProfissional,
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

  /** Sem `escolha` (nenhum histórico oferecido) o corpo continua só com a credencial. */
  aceitar(token: string, escolha?: Omit<AceitarConviteAcompanhamento, 'token'>) {
    return this.post<AceiteConviteAcompanhamento>('/aceitar', { token, ...escolha });
  }

  consultarPiloto() {
    return this.request<ConsultaPilotoProfissional>('/piloto-profissional', { method: 'GET' });
  }

  avisos() {
    return this.request<AvisoContaAcompanhamento[]>('/convites-acompanhamento/avisos', { method: 'GET' });
  }

  private post<T>(path: string, body: object): Promise<T> {
    return this.request<T>(`/convites-acompanhamento${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  private async request<T>(path: string, options: RequestInit): Promise<T> {
    const response = await this.fetchFn(`${this.baseUrl}${path}`, {
      ...options,
      headers: { ...options.headers, Authorization: `Bearer ${await this.getAccessToken()}` },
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
