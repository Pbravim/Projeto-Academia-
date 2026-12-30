import type { Buscar } from './autorizado';
import { ErroDaApi } from './cliente';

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

/** A API do Nest devolve `{ message }` como texto ou lista de textos. */
async function mensagemDaApi(resposta: Response): Promise<string> {
  try {
    const corpo = (await resposta.json()) as { message?: unknown };
    if (typeof corpo.message === 'string') return corpo.message;
    if (Array.isArray(corpo.message) && typeof corpo.message[0] === 'string') return corpo.message[0];
  } catch { /* corpo vazio ou não-JSON: fica a mensagem genérica */ }
  return `A API respondeu ${resposta.status}.`;
}

/** Rotas de revisão de cadastro. `buscar` já deve mandar o token (ver `criarBuscaAutorizada`). */
export function criarApiDeCadastros(baseUrl: string, buscar: Buscar): ApiDeCadastros {
  const base = `${baseUrl.replace(/\/+$/, '')}/cadastro-profissional`;

  async function chamar(caminho: string, init: RequestInit = {}): Promise<Response> {
    let resposta: Response;
    try {
      resposta = await buscar(`${base}${caminho}`, init);
    } catch {
      throw new ErroDaApi(0, 'Sem resposta do servidor.');
    }
    if (!resposta.ok) throw new ErroDaApi(resposta.status, await mensagemDaApi(resposta));
    return resposta;
  }
  const json = async <T>(caminho: string, init?: RequestInit) => (await (await chamar(caminho, init)).json()) as T;

  return {
    pendentes: () => json<Pedido[]>('/revisao'),
    revalidacoes: (cursor) => json<FilaDeRevalidacao>(`/revisao/revalidacoes${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`),
    revisar: (id, decisao) => json<Pedido>(`/revisao/${encodeURIComponent(id)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(decisao),
    }),
    cip: async (id) => (await chamar(`/${encodeURIComponent(id)}/cip`)).blob(),
  };
}
