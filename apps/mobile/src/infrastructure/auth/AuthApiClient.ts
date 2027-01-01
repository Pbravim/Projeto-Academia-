import type {
  AuthTokensDto, EsqueciSenhaDto, ExcluirContaDto, LoginDto, RedefinirSenhaDto, RefreshDto, RegisterDto, TrocarSenhaDto,
} from '@academia/contracts';

export class AuthApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Motivo da recusa, quando a API informa um. */
    readonly code?: string,
  ) {
    super(message);
    this.name = 'AuthApiError';
  }
}

type FetchFn = typeof fetch;

async function codigoDaRecusa(response: Response): Promise<string | undefined> {
  try {
    const { code } = (await response.json()) as { code?: unknown };
    return typeof code === 'string' ? code : undefined;
  } catch {
    return undefined; // corpo vazio ou não-JSON
  }
}

const comToken = (accessToken: string) => ({ Authorization: `Bearer ${accessToken}` });

/**
 * Thin HTTP client for the backend auth endpoints (`/auth/register|login|refresh|senha`) and
 * the account itself (`/conta`).
 * `fetch` is injected so the client is unit-testable without a network or native runtime.
 */
export class AuthApiClient {
  constructor(
    private readonly baseUrl: string,
    private readonly fetchFn: FetchFn = fetch,
  ) {}

  register(input: RegisterDto): Promise<AuthTokensDto> {
    return this.post('/auth/register', input);
  }

  login(input: LoginDto): Promise<AuthTokensDto> {
    return this.post('/auth/login', input);
  }

  refresh(input: RefreshDto): Promise<AuthTokensDto> {
    return this.post('/auth/refresh', input);
  }

  /** A resposta é a mesma com ou sem conta: a API nunca diz se o e-mail existe. */
  async esqueciSenha(input: EsqueciSenhaDto): Promise<void> {
    await this.send('/auth/senha/esqueci', input);
  }

  async redefinirSenha(input: RedefinirSenhaDto): Promise<void> {
    await this.send('/auth/senha/redefinir', input);
  }

  trocarSenha(accessToken: string, input: TrocarSenhaDto): Promise<AuthTokensDto> {
    return this.post('/auth/senha/trocar', input, comToken(accessToken));
  }

  /**
   * Só o 204 da API confirma: é ele que autoriza apagar os dados do aparelho. Outro 2xx pode ser de um intermediário (a
   * página de entrada de um Wi-Fi, por exemplo) e vale como falta de resposta.
   */
  async excluirConta(accessToken: string, input: ExcluirContaDto): Promise<void> {
    const { status } = await this.send('/conta/excluir', input, comToken(accessToken));
    if (status !== 204) throw new Error(`Exclusão sem confirmação da API: ${status}`);
  }

  /** O JSON como veio: é um arquivo para a pessoa guardar, o app não o interpreta. */
  async exportarDados(accessToken: string): Promise<string> {
    return (await this.pedir('/conta/exportacao', { headers: comToken(accessToken) })).text();
  }

  private async post(path: string, body: unknown, headers?: Record<string, string>): Promise<AuthTokensDto> {
    return (await (await this.send(path, body, headers)).json()) as AuthTokensDto;
  }

  private send(path: string, body: unknown, headers?: Record<string, string>): Promise<Response> {
    return this.pedir(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  }

  private async pedir(path: string, init: RequestInit): Promise<Response> {
    const response = await this.fetchFn(`${this.baseUrl}${path}`, init);
    if (!response.ok) {
      throw new AuthApiError(`Auth request failed: ${response.status}`, response.status, await codigoDaRecusa(response));
    }
    return response;
  }
}
