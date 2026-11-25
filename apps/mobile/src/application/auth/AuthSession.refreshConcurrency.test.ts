import { describe, expect, it, vi } from 'vitest';

import { AuthApiClient, AuthApiError } from '../../infrastructure/auth/AuthApiClient';
import type { TokenStore } from '../../infrastructure/auth/TokenStore';

import { AuthSession, NotAuthenticatedError } from './AuthSession';

function setup() {
  const original = {
    email: 'primeira@example.test',
    accessToken: `header.${btoa(JSON.stringify({ exp: 1 }))}.signature`,
    refreshToken: 'refresh-previous',
  };
  const store = {
    load: vi.fn().mockResolvedValue(original),
    save: vi.fn().mockResolvedValue(undefined),
    clear: vi.fn().mockResolvedValue(undefined),
  } satisfies TokenStore;
  const fetchFn = vi.fn<typeof fetch>();
  const session = new AuthSession(new AuthApiClient('https://api.example.test', fetchFn), store, () => 10_000);
  return { session, store, fetchFn };
}

describe('renovação de sessão compartilhada com o cadastro profissional', () => {
  it('reaproveita a renovação do token entre chamadas concorrentes', async () => {
    const { fetchFn, session, store } = setup();
    fetchFn.mockResolvedValue(Response.json({ accessToken: 'fresh', refreshToken: 'refresh-next' }));
    await session.restore();
    await expect(Promise.all([session.getAccessToken(), session.getAccessToken()])).resolves.toEqual(['fresh', 'fresh']);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(store.save).toHaveBeenCalledTimes(1);
  });

  it('descarta uma renovação concluída depois do logout', async () => {
    const { fetchFn, session, store } = setup();
    const response = Promise.withResolvers<Response>();
    fetchFn.mockReturnValue(response.promise);
    await session.restore();
    const refreshing = session.getAccessToken();
    await session.logout();
    response.resolve(Response.json({ accessToken: 'fresh', refreshToken: 'refresh-next' }));
    await expect(refreshing).rejects.toBeInstanceOf(NotAuthenticatedError);
    expect(session.email).toBeNull();
    expect(store.save).not.toHaveBeenCalled();
  });

  it('preserva a nova conta quando uma renovação da conta anterior falha', async () => {
    const { fetchFn, session, store } = setup();
    const response = Promise.withResolvers<Response>();
    fetchFn.mockReturnValueOnce(response.promise)
      .mockResolvedValueOnce(Response.json({ accessToken: 'new-account', refreshToken: 'another-refresh' }));
    await session.restore();
    const refreshing = session.getAccessToken();
    await session.login('segunda@example.test', 'x'.repeat(12));
    response.resolve(new Response(null, { status: 401 }));
    await expect(refreshing).rejects.toBeInstanceOf(AuthApiError);
    expect(session.email).toBe('segunda@example.test');
    expect(await session.getAccessToken()).toBe('new-account');
    expect(store.clear).not.toHaveBeenCalled();
  });
});
