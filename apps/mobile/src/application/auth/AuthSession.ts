import { AuthApiClient, AuthApiError } from '../../infrastructure/auth/AuthApiClient';
import type { StoredTokens, TokenStore } from '../../infrastructure/auth/TokenStore';

export class NotAuthenticatedError extends Error {
  constructor() {
    super('Not authenticated');
    this.name = 'NotAuthenticatedError';
  }
}

/** Reads the `exp` claim (seconds since epoch) from a JWT without verifying it. */
function readJwtClaims(jwt: string): { exp?: number; sub?: string } | null {
  const parts = jwt.split('.');
  if (parts.length < 2) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(base64)) as { exp?: number; sub?: string };
  } catch {
    return null;
  }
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
    const tokens = await this.client.register({ email, password, name });
    await this.persist(email, tokens);
  }

  async login(email: string, password: string): Promise<void> {
    const tokens = await this.client.login({ email, password });
    await this.persist(email, tokens);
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
    const accessToken = await this.getAccessToken();
    const conta = this.accountId;
    const tokens = await this.client.trocarSenha(accessToken, { senhaAtual, novaSenha });
    if (!this.tokens || this.accountId !== conta) throw new NotAuthenticatedError();
    await this.persist(this.tokens.email, tokens);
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
    if (stillValid) return current.accessToken;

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
        await this.logout(false);
      }
      throw err;
    }
  }

  private async persist(email: string, tokens: { accessToken: string; refreshToken: string }): Promise<void> {
    this.tokens = { email, accessToken: tokens.accessToken, refreshToken: tokens.refreshToken };
    await this.store.save(this.tokens);
    this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}
