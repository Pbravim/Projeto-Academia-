import type {
  AvaliacaoCompartilhada, Avaliacao, PaginaItensCompartilhados, PaginaSessoesCompartilhadas, PlanoPrescritoRecebido,
  PrescricaoRecebida, RegistroVinculoAcompanhamento, RelatoriosCicloDoVinculo,
} from '@academia/contracts';

import type { Buscar } from './autorizado';
import { criarChamada } from './chamada';
import { comRecusasExplicadas } from './recusas';

/** Só leitura: o que o personal vê dos seus alunos. */
export interface ApiDeAlunos {
  vinculos(): Promise<RegistroVinculoAcompanhamento[]>;
  sessoes(vinculoId: string, cursor?: string): Promise<PaginaSessoesCompartilhadas>;
  /** Da mais nova para a mais antiga, uma página por vez. */
  sessoesRecentes(vinculoId: string, cursor?: string): Promise<PaginaSessoesCompartilhadas>;
  itensCompartilhados(vinculoId: string, cursor?: string): Promise<PaginaItensCompartilhados>;
  avaliacaoCompartilhada(vinculoId: string, avaliacaoId: string): Promise<AvaliacaoCompartilhada>;
  avaliacoes(vinculoId: string): Promise<Avaliacao[]>;
  relatorios(vinculoId: string): Promise<RelatoriosCicloDoVinculo>;
  planos(vinculoId: string): Promise<PlanoPrescritoRecebido[]>;
  fichas(vinculoId: string): Promise<PrescricaoRecebida[]>;
}

/** `buscar` já deve mandar o token. */
export function criarApiDeAlunos(baseUrl: string, buscar: Buscar): ApiDeAlunos {
  const { json } = criarChamada(baseUrl.replace(/\/+$/, ''), comRecusasExplicadas(buscar));
  const id = encodeURIComponent;
  // Leituras da linha do tempo e da comparação não ficam esperando para sempre.
  const comPrazo = <T>(caminho: string) => json<T>(caminho, { signal: AbortSignal.timeout(30_000) });
  const compartilhados = (vinculoId: string) => `/vinculos-acompanhamento/personal/${id(vinculoId)}/compartilhamentos`;
  const pagina = (cursor?: string) => (cursor ? `?cursor=${id(cursor)}` : '');
  return {
    vinculos: () => json('/vinculos-acompanhamento/personal'),
    sessoes: (vinculoId, cursor) => json(`${compartilhados(vinculoId)}/sessoes${pagina(cursor)}`),
    sessoesRecentes: (vinculoId, cursor) => json(`${compartilhados(vinculoId)}/sessoes?ordem=recentes${cursor ? `&cursor=${id(cursor)}` : ''}`),
    itensCompartilhados: (vinculoId, cursor) => comPrazo(`${compartilhados(vinculoId)}/itens${pagina(cursor)}`),
    avaliacaoCompartilhada: (vinculoId, avaliacaoId) => comPrazo(`${compartilhados(vinculoId)}/itens/avaliacoes/${id(avaliacaoId)}`),
    avaliacoes: (vinculoId) => comPrazo(`/avaliacoes/vinculos/${id(vinculoId)}/consulta/personal`),
    relatorios: (vinculoId) => json(`/relatorios-ciclo/vinculos/${id(vinculoId)}`),
    planos: (vinculoId) => json(`/prescricoes/planos/publicados?vinculoId=${id(vinculoId)}`),
    fichas: (vinculoId) => json(`/prescricoes/vinculos/${id(vinculoId)}`),
  };
}
