export interface Tokens {
  accessToken: string;
  refreshToken: string;
}

export interface ContaAtual {
  id: string;
  email: string;
  name: string | null;
  papel: 'usuario' | 'administrador';
  permissoes: {
    revisarCadastros: boolean;
    administrarPiloto: boolean;
    /** Personal com acesso ao piloto profissional; a API só manda quando é verdadeiro. */
    acompanharAlunos?: boolean;
  };
}

/** Falha de uma chamada à API, com o status HTTP (0 = sem resposta). `motivos`: todos os que a API deu; a mensagem é o primeiro. */
export class ErroDaApi extends Error {
  constructor(readonly status: number, mensagem: string, readonly code?: string, readonly motivos: string[] = []) {
    super(mensagem);
    this.name = 'ErroDaApi';
  }
}

type Buscar = (url: string, init?: RequestInit) => Promise<Response>;

export interface ClienteDaApi {
  login(email: string, senha: string): Promise<Tokens>;
  renovar(refreshToken: string): Promise<Tokens>;
  contaAtual(accessToken: string): Promise<ContaAtual>;
}

const semBarraFinal = (url: string) => url.replace(/\/+$/, '');

/** Cliente da API do painel. `baseUrl` termina em `/api/v1` (ou é só `/api/v1`, pelo proxy). */
export function criarCliente(baseUrl: string, buscar: Buscar = (url, init) => fetch(url, init)): ClienteDaApi {
  const base = semBarraFinal(baseUrl);

  async function chamar<T>(caminho: string, init: RequestInit): Promise<T> {
    let resposta: Response;
    try {
      resposta = await buscar(`${base}${caminho}`, { ...init, headers: { Accept: 'application/json', ...init.headers } });
    } catch {
      throw new ErroDaApi(0, 'Sem resposta do servidor.');
    }
    if (!resposta.ok) throw new ErroDaApi(resposta.status, `A API respondeu ${resposta.status}.`);
    return (await resposta.json()) as T;
  }

  const enviar = (corpo: unknown): RequestInit => ({
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
  });

  return {
    login: (email, senha) => chamar<Tokens>('/auth/login', enviar({ email: email.trim(), password: senha })),
    renovar: (refreshToken) => chamar<Tokens>('/auth/refresh', enviar({ refreshToken })),
    contaAtual: (accessToken) => chamar<ContaAtual>('/auth/me', { method: 'GET', headers: { Authorization: `Bearer ${accessToken}` } }),
  };
}
