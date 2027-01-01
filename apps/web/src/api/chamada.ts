import type { Buscar } from './autorizado';
import { ErroDaApi } from './cliente';

/** A API do Nest devolve `{ message }` como texto ou lista de textos. */
async function erroDaResposta(resposta: Response): Promise<ErroDaApi> {
  let motivos: string[] = [];
  let code: unknown;
  try {
    const corpo = (await resposta.json()) as { message?: unknown; code?: unknown };
    motivos = [corpo.message].flat().filter((motivo) => typeof motivo === 'string');
    code = corpo.code;
  } catch { /* corpo vazio ou não-JSON: fica a mensagem genérica */ }
  return new ErroDaApi(
    resposta.status, motivos[0] ?? `A API respondeu ${resposta.status}.`, typeof code === 'string' ? code : undefined, motivos,
  );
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
    if (!resposta.ok) throw await erroDaResposta(resposta);
    return resposta;
  }
  const json = async <T>(caminho: string, init?: RequestInit) => (await (await chamar(caminho, init)).json()) as T;
  return { chamar, json };
}
