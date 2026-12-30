export type Buscar = (url: string, init?: RequestInit) => Promise<Response>;

export interface FonteDeToken {
  tokenDeAcesso(): string | null;
  renovarAcesso(): Promise<string | null>;
}

/**
 * Busca que manda o token de acesso da sessão. Se a API responder 401, renova
 * o token e repete a chamada uma vez; se a sessão acabou, devolve o 401.
 */
export function criarBuscaAutorizada(fonte: FonteDeToken, buscar: Buscar = (url, init) => fetch(url, init)): Buscar {
  return async (url, init) => {
    const com = (token: string) =>
      buscar(url, { ...init, headers: { ...(init?.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` } });

    const token = fonte.tokenDeAcesso() ?? (await fonte.renovarAcesso());
    if (!token) return new Response(null, { status: 401 });
    const resposta = await com(token);
    if (resposta.status !== 401) return resposta;
    const novo = await fonte.renovarAcesso();
    return novo ? com(novo) : resposta;
  };
}
