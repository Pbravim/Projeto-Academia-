import type { AuthSession } from './AuthSession';

export type RenovacaoDeToken = Pick<AuthSession, 'renovarRecusado'>;

/** Envia com o token; se a API responder 401, renova e repete uma única vez. Sem renovação possível, devolve o 401. */
export async function enviarRenovando<R extends { status: number }>(
  sessao: RenovacaoDeToken, token: string, enviar: (token: string) => Promise<R>,
): Promise<R> {
  const resposta = await enviar(token);
  if (resposta.status !== 401) return resposta;
  const novo = await sessao.renovarRecusado(token);
  return novo ? enviar(novo) : resposta;
}

/** O `fetch` de todos os clientes que mandam o token da sessão (ver {@link enviarRenovando}). */
export function criarBuscaAutenticada(sessao: RenovacaoDeToken, buscar: typeof fetch = (url, init) => fetch(url, init)): typeof fetch {
  return async (url, init) => {
    const cabecalhos = init?.headers as Record<string, string> | undefined;
    const token = /^Bearer (.+)$/.exec(cabecalhos?.Authorization ?? '')?.[1];
    if (!token) return buscar(url, init);
    return enviarRenovando(sessao, token, (atual) => buscar(url, { ...init, headers: { ...cabecalhos, Authorization: `Bearer ${atual}` } }));
  };
}
