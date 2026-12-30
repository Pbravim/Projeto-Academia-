import type { Buscar } from './autorizado';
import { ErroDaApi } from './cliente';

/** A API do Nest devolve `{ message }` como texto ou lista de textos. */
async function mensagemDaApi(resposta: Response): Promise<string> {
  try {
    const corpo = (await resposta.json()) as { message?: unknown };
    if (typeof corpo.message === 'string') return corpo.message;
    if (Array.isArray(corpo.message) && typeof corpo.message[0] === 'string') return corpo.message[0];
  } catch { /* corpo vazio ou não-JSON: fica a mensagem genérica */ }
  return `A API respondeu ${resposta.status}.`;
}

/** Chamada a uma área da API: falha de rede vira status 0; resposta de erro leva a mensagem da API. */
export function criarChamada(base: string, buscar: Buscar) {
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
  return { chamar, json };
}
