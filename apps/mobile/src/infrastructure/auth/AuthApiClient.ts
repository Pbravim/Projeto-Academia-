import type {
  AuthTokensDto, EsqueciSenhaDto, LoginDto, RedefinirSenhaDto, RefreshDto, RegisterDto, TrocarSenhaDto,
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

/**
 * Thin HTTP client for the backend auth endpoints (`/auth/register|login|refresh|senha`).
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
    return this.post('/auth/senha/trocar', input, { Authorization: `Bearer ${accessToken}` });
  }

  private async post(path: string, body: unknown, headers?: Record<string, string>): Promise<AuthTokensDto> {
    return (await (await this.send(path, body, headers)).json()) as AuthTokensDto;
  }

  private async send(path: string, body: unknown, headers?: Record<string, string>): Promise<Response> {
    const response = await this.fetchFn(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      throw new AuthApiError(`Auth request failed: ${response.status}`, response.status, await codigoDaRecusa(response));
    }
    return response;
  }
}
