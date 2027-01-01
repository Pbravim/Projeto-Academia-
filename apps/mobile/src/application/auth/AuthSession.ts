import { AuthApiClient, AuthApiError } from '../../infrastructure/auth/AuthApiClient';
import type { StoredTokens, TokenStore } from '../../infrastructure/auth/TokenStore';

export class NotAuthenticatedError extends Error {
  constructor() {
    super('Not authenticated');
    this.name = 'NotAuthenticatedError';
  }
}

/** Reads the `exp` claim (seconds since epoch) from a JWT without verifying it. */
function readJwtClaims(jwt: string): { exp?: number; sub?: string; email?: string } | null {
  const parts = jwt.split('.');
  if (parts.length < 2) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(base64)) as { exp?: number; sub?: string; email?: string };
  } catch {
    return null;
  }
}

/**
 * O login aceita o e-mail em outra caixa; a sessão guarda o cadastrado, que vem no token. O backup compara este
 * endereço para saber se a conta mudou, e uma grafia diferente faria a mesma pessoa perder o que não enviou.
 */
function emailCadastrado(digitado: string, accessToken: string): string {
  const doToken = readJwtClaims(accessToken)?.email;
  return typeof doToken === 'string' && doToken.toLowerCase() === digitado.trim().toLowerCase() ? doToken : digitado;
}

/**
 * Owns the authenticated session: login / register / logout and minting a fresh
 * access token (refreshing transparently when the current one is near expiry).
 * Offline-first: workouts remain available without a session. Online account
 * features share these credentials and the same in-flight token refresh.
 */
export class AuthSession {
  private tokens: StoredTokens | null = null;
  private refreshing: { refreshToken: string; result: Promise<string> } | null = null;
  private readonly listeners = new Set<() => void>();
  private antesDeEncerrarRecusada?: () => Promise<void>;
  private depoisDeEntrar?: () => Promise<void>;
  private entradasEmCurso = 0;

  constructor(
    private readonly client: AuthApiClient,
    private readonly store: TokenStore,
    private readonly now: () => number = () => Date.now(),
    /** Refresh this many ms before the access token actually expires. */
    private readonly refreshSkewMs = 30_000,
    /**
     * Invoked after the tokens are cleared on logout. Wired by the composition
     * root to clear the sync cursor — a stale cursor from a previous account
     * would hide the next account's history on the first pull.
     */
    private readonly onLogout?: () => Promise<void>,
    private readonly onBeforeLogout?: () => Promise<void>,
  ) {}

  /** Rehydrate a previously-saved session at app start. */
  async restore(): Promise<void> {
    const previous = this.tokens;
    const stored = await this.store.load();
    if (this.tokens !== previous) return;
    this.tokens = stored;
    this.notify();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /**
   * Avisa quando o servidor recusa a renovação (401): a senha mudou, a sessão venceu ou a conta não existe mais. A sessão
   * só sai depois que o ouvinte termina, para ele ainda saber de quem ela era.
   */
  aoSerRecusada(ouvinte: () => Promise<void>): void {
    this.antesDeEncerrarRecusada = ouvinte;
  }

  isAuthenticated(): boolean {
    return this.tokens !== null;
  }

  get email(): string | null {
    return this.tokens?.email ?? null;
  }

  get accountId(): string | null {
    const sub = this.tokens && readJwtClaims(this.tokens.accessToken)?.sub;
    return typeof sub === 'string' && sub.length ? sub : null;
  }

  async register(email: string, password: string, name?: string): Promise<void> {
    await this.entrar(() => this.client.register({ email, password, name }), () => email);
  }

  async login(email: string, password: string): Promise<void> {
    await this.entrar(() => this.client.login({ email, password }), (accessToken) => emailCadastrado(email, accessToken));
  }

  /** Há um login ou cadastro à espera do servidor: a conta que vai ficar conectada ainda não é conhecida. */
  get entrando(): boolean {
    return this.entradasEmCurso > 0;
  }

  /** Avisa que alguém entrou, já com a sessão nova e antes de os outros ouvintes saberem. */
  aoEntrar(ouvinte: () => Promise<void>): void {
    this.depoisDeEntrar = ouvinte;
  }

  private async entrar(
    pedir: () => Promise<{ accessToken: string; refreshToken: string }>, emailDaConta: (accessToken: string) => string,
  ): Promise<void> {
    this.entradasEmCurso += 1;
    try {
      const tokens = await pedir();
      await this.persist(emailDaConta(tokens.accessToken), tokens, this.depoisDeEntrar);
    } finally {
      this.entradasEmCurso -= 1;
    }
  }

  async pedirCodigoDeSenha(email: string): Promise<void> {
    await this.client.esqueciSenha({ email: email.trim() });
  }

  /** Não entra na conta: quem redefiniu volta para a entrada e usa a senha nova. */
  async redefinirSenha(email: string, codigo: string, novaSenha: string): Promise<void> {
    await this.client.redefinirSenha({ email: email.trim(), codigo: codigo.trim(), novaSenha });
  }

  /**
   * A API encerra todas as sessões da conta e devolve tokens novos: este aparelho continua conectado.
   * Se a conta deste aparelho mudou durante a espera, a resposta é descartada.
   */
  async trocarSenha(senhaAtual: string, novaSenha: string): Promise<void> {
    const { conta, resposta: tokens } = await this.comToken((token) => this.client.trocarSenha(token, { senhaAtual, novaSenha }));
    if (!this.tokens || this.accountId !== conta) throw new NotAuthenticatedError();
    await this.persist(this.tokens.email, tokens);
  }

  /**
   * Apaga a conta no servidor. Não encerra a sessão deste aparelho: quem chama ainda precisa saber de quem são os
   * dados locais a apagar (ver `criarContaNaNuvem`).
   */
  async excluirConta(senhaAtual: string): Promise<void> {
    await this.comToken((token) => this.client.excluirConta(token, { senhaAtual }));
  }

  /** @throws {NotAuthenticatedError} a conta do aparelho mudou durante a espera: o arquivo seria de outra pessoa. */
  async exportarDados(): Promise<string> {
    const { conta, resposta } = await this.comToken((token) => this.client.exportarDados(token));
    if (!this.tokens || this.accountId !== conta) throw new NotAuthenticatedError();
    return resposta;
  }

  /** Envia com o token da sessão; se a API o recusar (401), renova e repete uma vez. Diz de que conta era o token. */
  private async comToken<T>(enviar: (token: string) => Promise<T>): Promise<{ conta: string | null; resposta: T }> {
    const accessToken = await this.getAccessToken();
    const conta = this.accountId;
    const resposta = await enviar(accessToken).catch(async (erro: unknown) => {
      const novo = erro instanceof AuthApiError && erro.status === 401 ? await this.renovarRecusado(accessToken) : null;
      if (!novo) throw erro;
      return enviar(novo);
    });
    return { conta, resposta };
  }

  async logout(notifyServer = true): Promise<void> {
    if (notifyServer) {
      try {
        await Promise.race([
          this.onBeforeLogout?.() ?? Promise.resolve(),
          new Promise<void>((resolve) => setTimeout(resolve, 1500)),
        ]);
      } catch { /* logout must still clear local credentials */ }
    }
    this.tokens = null;
    try {
      await this.store.clear();
      await this.onLogout?.();
    } finally {
      this.notify();
    }
  }

  /**
   * Returns a valid access token, refreshing first if the current one is expired
   * or within the skew window. Throws {@link NotAuthenticatedError} when logged
   * out, and clears the session if the refresh token is rejected.
   */
  async getAccessToken(): Promise<string> {
    const current = this.tokens;
    if (!current) throw new NotAuthenticatedError();

    const exp = readJwtClaims(current.accessToken)?.exp;
    const stillValid = typeof exp !== 'number' || this.now() < exp * 1000 - this.refreshSkewMs;
    return stillValid ? current.accessToken : this.renovar(current);
  }

  /**
   * A API recusou (401) um token que parecia válido: a senha mudou em outro lugar, por exemplo. Devolve o token para
   * repetir a chamada uma vez, ou `null` se não há com o que repetir: a sessão acabou (a renovação recusada já a
   * encerra) ou agora é de outra conta. Uma falha passageira na renovação é lançada, e a sessão continua.
   */
  async renovarRecusado(recusado: string): Promise<string | null> {
    const current = this.tokens;
    if (!current) return null;
    if (current.accessToken !== recusado) {
      // Outra chamada já renovou enquanto esta esperava; só serve se a conta ainda é a mesma.
      const conta = readJwtClaims(recusado)?.sub;
      return conta && conta === this.accountId ? current.accessToken : null;
    }
    try {
      const novo = await this.renovar(current);
      return this.tokens?.accessToken === novo ? novo : null;
    } catch (erro) {
      if (erro instanceof AuthApiError && (erro.status === 401 || erro.status === 403)) return null;
      throw erro;
    }
  }

  /** O token de renovação só vale uma vez: chamadas simultâneas dividem a mesma renovação. */
  private async renovar(current: StoredTokens): Promise<string> {
    if (this.refreshing?.refreshToken === current.refreshToken) return this.refreshing.result;
    const refreshing = { refreshToken: current.refreshToken, result: this.refresh(current) };
    this.refreshing = refreshing;
    try {
      return await refreshing.result;
    } finally {
      if (this.refreshing === refreshing) this.refreshing = null;
    }
  }

  private async refresh(current: StoredTokens): Promise<string> {
    try {
      const refreshed = await this.client.refresh({ refreshToken: current.refreshToken });
      if (this.tokens?.refreshToken !== current.refreshToken) throw new NotAuthenticatedError();
      await this.persist(current.email, refreshed);
      return refreshed.accessToken;
    } catch (err) {
      if (err instanceof AuthApiError && (err.status === 401 || err.status === 403)
        && this.tokens?.refreshToken === current.refreshToken) {
        if (err.status === 401) await this.antesDeEncerrarRecusada?.().catch(() => undefined);
        if (this.tokens?.refreshToken === current.refreshToken) await this.logout(false);
      }
      throw err;
    }
  }

  private async persist(email: string, tokens: { accessToken: string; refreshToken: string }, antesDeAvisar?: () => Promise<void>): Promise<void> {
    this.tokens = { email, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken };
    await this.store.save(this.tokens);
    await antesDeAvisar?.().catch(() => undefined);
    this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}
