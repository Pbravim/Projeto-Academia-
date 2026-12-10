import { describe, expect, it, vi } from 'vitest';

import { AuthApiClient } from '../../infrastructure/auth/AuthApiClient';
import type { StoredTokens, TokenStore } from '../../infrastructure/auth/TokenStore';

import { AuthSession } from './AuthSession';

function accessToken(exp: number) {
  const payload = btoa(JSON.stringify({ exp })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `header.${payload}.sig`;
}

class Store implements TokenStore {
  current: StoredTokens | null = null;
  async load() { return this.current; }
  async save(tokens: StoredTokens) { this.current = tokens; }
  async clear() { this.current = null; }
}

describe('Revogação do cadastro push da sessão', () => {
  it('executa a revogação autenticada antes de remover a sessão local', async () => {
    const store = new Store();
    store.current = { email: 'inventado@example.test', accessToken: accessToken(2000), refreshToken: 'refresh-fixture' };
    const revogar = vi.fn(async () => { expect(store.current).not.toBeNull(); });
    const session = new AuthSession(new AuthApiClient('https://example.test', vi.fn()), store, () => 0, undefined, undefined, revogar);
    await session.restore();

    await session.logout();

    expect(revogar).toHaveBeenCalledTimes(1);
    expect(session.isAuthenticated()).toBe(false);
    expect(store.current).toBeNull();
  });

  it('não tenta revogar com credencial expirada pelo próprio fluxo de refresh', async () => {
    const store = new Store();
    store.current = { email: 'inventado@example.test', accessToken: accessToken(10), refreshToken: 'refresh-fixture' };
    const revogar = vi.fn();
    const fetch = vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });
    const session = new AuthSession(new AuthApiClient('https://example.test', fetch), store, () => 1_000_000, undefined, undefined, revogar);
    await session.restore();

    await expect(session.getAccessToken()).rejects.toThrow();

    expect(revogar).not.toHaveBeenCalled();
    expect(session.isAuthenticated()).toBe(false);
  });
});
