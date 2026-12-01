import type {
  AtualizarPrescricao, ExercicioDePrescricao, IniciarSessaoPrescrita, PrescricaoRecebida, PublicarPrescricao, RegistroExercicioPrescrito,
  SessaoPrescritaRecebida, SincronizarSessaoPrescrita, VinculoPublicavel,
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
  atualizar(id: string, dados: AtualizarPrescricao) {
    return this.request<PrescricaoRecebida>(`/${encodeURIComponent(id)}/versoes`, dados);
  }
  retirar(id: string) { return this.request<PrescricaoRecebida>(`/${encodeURIComponent(id)}/retirar`, {}); }
  arquivar(id: string, arquivada: boolean) {
    return this.request<PrescricaoRecebida>(`/${encodeURIComponent(id)}/arquivamento`, { arquivada });
  }
  historico(id: string) { return this.request<SessaoPrescritaRecebida[]>(`/${encodeURIComponent(id)}/sessoes`); }
  iniciar(prescricaoId: string, id: string, inicio?: Omit<IniciarSessaoPrescrita, 'id'>) {
    return this.request<SessaoPrescritaRecebida>(`/${encodeURIComponent(prescricaoId)}/sessoes`, { id, ...inicio });
  }

  concluir(id: string, registros: RegistroExercicioPrescrito[]) {
    return this.request<SessaoPrescritaRecebida>(`/sessoes/${encodeURIComponent(id)}/concluir`, { registros });
  }

  sincronizar(prescricaoId: string, dados: SincronizarSessaoPrescrita) {
    return this.request<SessaoPrescritaRecebida>(`/${encodeURIComponent(prescricaoId)}/sessoes/sincronizar`, dados);
  }

  private async request<T>(path: string, dados?: object): Promise<T> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limite = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new PrescricoesApiError(408));
      }, 8_000);
    });
    try {
      return await Promise.race([this.enviar<T>(path, dados, controller.signal), limite]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async enviar<T>(path: string, dados: object | undefined, signal: AbortSignal): Promise<T> {
    const authorization = `Bearer ${await this.getAccessToken()}`;
    if (signal.aborted) throw new PrescricoesApiError(408);
    const response = await this.fetchFn(`${this.baseUrl}/prescricoes${path}`, dados ? {
      method: 'POST',
      headers: { Authorization: authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify(dados),
      signal,
    } : { headers: { Authorization: authorization }, signal });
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
