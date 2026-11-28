import type {
  ExercicioDePrescricao, PrescricaoRecebida, PublicarPrescricao, RegistroExercicioPrescrito,
  SessaoPrescritaRecebida, VinculoPublicavel,
} from '@academia/contracts';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';

export class PrescricoesApi {
  constructor(
    private readonly baseUrl: string,
    private readonly getAccessToken: () => Promise<string>,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  recebidas() { return this.request<PrescricaoRecebida[]>(''); }
  vinculosPublicaveis() { return this.request<VinculoPublicavel[]>('/vinculos-publicaveis'); }
  doVinculo(id: string) { return this.request<PrescricaoRecebida[]>(`/vinculos/${encodeURIComponent(id)}`); }
  catalogo(busca: string) {
    return this.request<ExercicioDePrescricao[]>(`/catalogo?busca=${encodeURIComponent(busca)}`);
  }

  publicar(dados: PublicarPrescricao) { return this.request<PrescricaoRecebida>('', dados); }
  consultar(id: string) { return this.request<PrescricaoRecebida>(`/${encodeURIComponent(id)}`); }
  historico(id: string) { return this.request<SessaoPrescritaRecebida[]>(`/${encodeURIComponent(id)}/sessoes`); }
  iniciar(prescricaoId: string, id: string) {
    return this.request<SessaoPrescritaRecebida>(`/${encodeURIComponent(prescricaoId)}/sessoes`, { id });
  }

  concluir(id: string, registros: RegistroExercicioPrescrito[]) {
    return this.request<SessaoPrescritaRecebida>(`/sessoes/${encodeURIComponent(id)}/concluir`, { registros });
  }

  private async request<T>(path: string, dados?: object): Promise<T> {
    const authorization = `Bearer ${await this.getAccessToken()}`;
    const response = await this.fetchFn(`${this.baseUrl}/prescricoes${path}`, dados ? {
      method: 'POST',
      headers: { Authorization: authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify(dados),
    } : { headers: { Authorization: authorization } });
    if (response.status === 401) throw new NotAuthenticatedError();
    if (!response.ok) throw new PrescricoesApiError(response.status);
    return await response.json() as T;
  }
}

export class PrescricoesApiError extends Error {
  constructor(readonly status: number) {
    super('Prescrição indisponível');
  }
}
