import type {
  CompartilhamentoRelatorioCiclo, EnviarRelatorioCiclo, RelatoriosCicloDoVinculo,
} from '@academia/contracts';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';
import { codigoDaRecusa, type CodigoRecusa, RecusaApiError } from '../vinculos-acompanhamento/recusaVinculoEmConsulta';

/** Relatório de ciclo compartilhado: a escolha e o envio do aluno, e a leitura do personal. */
export class RelatoriosCicloApi {
  constructor(
    private readonly baseUrl: string,
    private readonly getAccessToken: () => Promise<string>,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  /** A escolha do aluno neste vínculo. */
  compartilhamento(vinculoId: string) {
    return this.request<CompartilhamentoRelatorioCiclo>(vinculoId, '/compartilhamento', 'GET');
  }

  /** Liga ou desliga; desligar apaga as cópias no servidor. */
  alterar(vinculoId: string, compartilhando: boolean) {
    return this.request<CompartilhamentoRelatorioCiclo>(vinculoId, '/compartilhamento', 'POST', { compartilhando });
  }

  enviar(vinculoId: string, copia: EnviarRelatorioCiclo) {
    return this.request<{ atualizadoEm: string }>(vinculoId, '', 'POST', copia);
  }

  /** O que o personal do vínculo recebe. */
  recebidos(vinculoId: string) {
    return this.request<RelatoriosCicloDoVinculo>(vinculoId, '', 'GET');
  }

  private async request<T>(vinculoId: string, path: string, method: 'GET' | 'POST', dados?: unknown): Promise<T> {
    const response = await this.fetchFn(`${this.baseUrl}/relatorios-ciclo/vinculos/${encodeURIComponent(vinculoId)}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${await this.getAccessToken()}`,
        ...(dados === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: dados === undefined ? undefined : JSON.stringify(dados),
    });
    if (response.status === 401) throw new NotAuthenticatedError();
    if (!response.ok) throw new RelatoriosCicloApiError(response.status, response.status === 403 ? await codigoDaRecusa(response) : undefined);
    return await response.json() as T;
  }
}

export class RelatoriosCicloApiError extends RecusaApiError {
  constructor(status: number, code?: CodigoRecusa) {
    super('Relatório do ciclo indisponível', status, code);
  }
}

export type RelatoriosCicloClient = Pick<RelatoriosCicloApi, 'compartilhamento' | 'alterar' | 'enviar' | 'recebidos'>;
