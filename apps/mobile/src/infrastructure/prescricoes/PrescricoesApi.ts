import type {
  AprovarCanaisPecaDivulgacao, AtualizarPrescricao, CodigoVinculoEmConsulta, CriarPecaDivulgacao, DetalhesExercicioPrescrito, DiaDaSemana,
  DiaPlanoAplicado, EnviarPropostaPlanoSemanal, ExercicioDePrescricao, IniciarSessaoPrescrita, PecaDivulgacao,
  PrescricaoRecebida, PropostaPlanoSemanalRecebida, PublicarPrescricao, RegistroExercicioPrescrito,
  ResumoDoAcompanhamento, SessaoPrescritaRecebida, SincronizarSessaoPrescrita, VinculoPublicavel,
} from '@academia/contracts';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';

const PRESCRICOES = '/prescricoes';
const PECAS = '/pecas-divulgacao';

interface AnexoMidia { uri: string; name: string; type: string }
export type MidiaRecebida = { url: string } | { tipo: string; bytes: Uint8Array };

export class PrescricoesApi {
  constructor(
    private readonly baseUrl: string,
    private readonly getAccessToken: () => Promise<string>,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly localizarMidia?: (id: string) => Promise<AnexoMidia | undefined>,
  ) {}

  recebidas() { return this.request<PrescricaoRecebida[]>(''); }
  vinculosPublicaveis() { return this.request<VinculoPublicavel[]>('/vinculos-publicaveis'); }
  doVinculo(id: string) { return this.request<PrescricaoRecebida[]>(`/vinculos/${encodeURIComponent(id)}`); }
  resumoDoVinculo(id: string) { return this.request<ResumoDoAcompanhamento>(`/vinculos/${encodeURIComponent(id)}/resumo`); }
  listarPecasDivulgacao(papel: 'aluno' | 'personal') { return this.requestPeca<PecaDivulgacao[]>(`/${papel}`); }
  criarPecaDivulgacao(dados: CriarPecaDivulgacao) { return this.requestPeca<PecaDivulgacao>('', dados); }
  proporCanaisPeca(id: string, canais: string[]) { return this.requestPeca<PecaDivulgacao>(`/${encodeURIComponent(id)}/canais`, { canais }); }
  aprovarCanaisPeca(id: string, dados: AprovarCanaisPecaDivulgacao) {
    return this.requestPeca<PecaDivulgacao>(`/${encodeURIComponent(id)}/aceites`, dados);
  }
  revogarPecaDivulgacao(id: string) { return this.requestPeca<PecaDivulgacao>(`/${encodeURIComponent(id)}/revogacao`, {}); }
  async baixarPecaDivulgacao(id: string, canal: string): Promise<Uint8Array> {
    return this.comPrazo(`/${encodeURIComponent(id)}/arquivo?canal=${encodeURIComponent(canal)}`, {},
      async (response) => new Uint8Array(await response.arrayBuffer()), 60_000, PECAS);
  }
  enviarProposta(dados: EnviarPropostaPlanoSemanal) {
    const path = dados.substituiPrescricaoId ? '/propostas-plano/substituicoes' : '/propostas-plano';
    return this.request<PropostaPlanoSemanalRecebida>(path, dados);
  }
  propostasRecebidas(substituicoes = false) {
    return this.request<PropostaPlanoSemanalRecebida[]>(`/propostas-plano/${substituicoes ? 'substituicoes' : 'recebidas'}`);
  }
  aplicarDiaProposto(id: string, dia: DiaDaSemana) {
    return this.request<DiaPlanoAplicado>(`/propostas-plano/${encodeURIComponent(id)}/aplicar`, { dia });
  }
  catalogo(busca: string) {
    return this.request<ExercicioDePrescricao[]>(`/catalogo?busca=${encodeURIComponent(busca)}`);
  }

  async publicar(dados: PublicarPrescricao) { return this.request<PrescricaoRecebida>('', await this.comMidias(dados)); }
  consultar(id: string) { return this.request<PrescricaoRecebida>(`/${encodeURIComponent(id)}`); }
  async atualizar(id: string, dados: AtualizarPrescricao) {
    return this.request<PrescricaoRecebida>(`/${encodeURIComponent(id)}/versoes`, await this.comMidias(dados));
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

  midia(id: string, versao: number, exercicioId: string): Promise<MidiaRecebida> {
    return this.comPrazo<MidiaRecebida>(`/${encodeURIComponent(id)}/versoes/${versao}/exercicios/${encodeURIComponent(exercicioId)}/midia`,
      {}, async (resposta) => {
        const tipo = resposta.headers.get('Content-Type')?.split(';')[0] ?? '';
        if (tipo === 'application/json') return await resposta.json() as { url: string };
        return { tipo, bytes: new Uint8Array(await resposta.arrayBuffer()) };
      }, 60_000);
  }

  private async comMidias<T extends { exercicioIds: string[]; detalhesExercicios?: DetalhesExercicioPrescrito[] }>(dados: T): Promise<T> {
    if (!this.localizarMidia) return dados;
    const detalhes = new Map(dados.detalhesExercicios?.map((item) => [item.exercicioId, item]));
    for (const exercicioId of dados.exercicioIds) {
      const anexo = await this.localizarMidia(exercicioId);
      if (!anexo) continue;
      const body = new FormData();
      body.append('midia', anexo as unknown as Blob);
      const { id } = await this.comPrazo(`/catalogo/${encodeURIComponent(exercicioId)}/midia`, { method: 'POST', body },
        async (resposta) => await resposta.json() as { id: string }, 60_000).catch((erro: unknown) => {
          if (erro instanceof PrescricoesApiError && (erro.status === 400 || erro.status === 413)) {
            throw new FormatoMidiaPrescritaError();
          }
          throw erro;
        });
      detalhes.set(exercicioId, { ...detalhes.get(exercicioId), exercicioId, midiaId: id });
    }
    return detalhes.size ? { ...dados, detalhesExercicios: [...detalhes.values()] } : dados;
  }

  private request<T>(path: string, dados?: object, prefixo = PRESCRICOES) {
    const opcoes: RequestInit = dados ? {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dados),
    } : {};
    return this.comPrazo(path, opcoes, async (resposta) => await resposta.json() as T, 8_000, prefixo);
  }

  private requestPeca<T>(path: string, dados?: object) {
    return this.request<T>(path, dados, PECAS);
  }

  private async comPrazo<T>(
    path: string, opcoes: RequestInit, ler: (resposta: Response) => Promise<T>, ms = 8_000, prefixo = PRESCRICOES,
  ): Promise<T> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limite = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new PrescricoesApiError(408));
      }, ms);
    });
    try {
      return await Promise.race([this.enviar(`${prefixo}${path}`, opcoes, controller.signal).then(ler), limite]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async enviar(path: string, opcoes: RequestInit, signal: AbortSignal) {
    const authorization = `Bearer ${await this.getAccessToken()}`;
    if (signal.aborted) throw new PrescricoesApiError(408);
    const response = await this.fetchFn(`${this.baseUrl}${path}`, {
      ...opcoes, headers: { ...opcoes.headers, Authorization: authorization }, signal,
    });
    if (response.status === 401) throw new NotAuthenticatedError();
    if (!response.ok) throw new PrescricoesApiError(response.status, response.status === 403 ? await codigoDaRecusa(response) : undefined);
    return response;
  }
}

/** Só o código que o app sabe explicar; corpo ausente ou ilegível é uma recusa sem código. */
async function codigoDaRecusa(response: Response): Promise<CodigoVinculoEmConsulta | undefined> {
  try {
    const { code } = await response.json() as { code?: unknown };
    return code === 'VINCULO_EM_CONSULTA' ? code : undefined;
  } catch {
    return undefined;
  }
}

export class PrescricoesApiError extends Error {
  constructor(readonly status: number, readonly code?: CodigoVinculoEmConsulta) {
    super('Prescrição indisponível');
  }
}

/** O servidor recusou porque o vínculo está em Modo de consulta pela redução do limite de alunos ativos (#111). */
export function vinculoEmConsulta(erro: unknown): boolean {
  return erro instanceof PrescricoesApiError && erro.code === 'VINCULO_EM_CONSULTA';
}

export class FormatoMidiaPrescritaError extends Error {}
