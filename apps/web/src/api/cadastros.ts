import type { Buscar } from './autorizado';
import { criarChamada } from './chamada';

export type ResultadoDaRevisao = 'APROVADO' | 'RECUSADO' | 'DEVOLVIDO' | 'CIP_SOLICITADA';

export interface Pedido {
  id: string;
  nome: string;
  numeroRegistro: string;
  conselhoRegional: string;
  estado: 'PENDENTE' | 'ENCERRADO' | ResultadoDaRevisao;
  solicitadoEm: string;
  revisadoEm: string | null;
  motivo?: string;
  /** Ausente na primeira rodada. */
  rodada?: number;
  temCip?: boolean;
  validadeCip?: string;
  revisaoAnualEm?: string;
  motivoRevalidacao?: 'SEM_VALIDADE' | 'VENCIMENTO' | 'ANUAL';
}

export interface Decisao {
  resultado: ResultadoDaRevisao;
  motivo?: string;
  rodada?: number;
  validadeCip?: string;
}

export interface FilaDeRevalidacao { pedidos: Pedido[]; proximoCursor?: string }

export interface ApiDeCadastros {
  pendentes(): Promise<Pedido[]>;
  revalidacoes(cursor?: string): Promise<FilaDeRevalidacao>;
  revisar(id: string, decisao: Decisao): Promise<Pedido>;
  cip(id: string): Promise<Blob>;
}

/** Rotas de revisão de cadastro. `buscar` já deve mandar o token (ver `criarBuscaAutorizada`). */
export function criarApiDeCadastros(baseUrl: string, buscar: Buscar): ApiDeCadastros {
  const base = `${baseUrl.replace(/\/+$/, '')}/cadastro-profissional`;

  const { chamar, json } = criarChamada(base, buscar);

  return {
    pendentes: () => json<Pedido[]>('/revisao'),
    revalidacoes: (cursor) => json<FilaDeRevalidacao>(`/revisao/revalidacoes${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`),
    revisar: (id, decisao) => json<Pedido>(`/revisao/${encodeURIComponent(id)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(decisao),
    }),
    cip: async (id) => (await chamar(`/${encodeURIComponent(id)}/cip`)).blob(),
  };
}
