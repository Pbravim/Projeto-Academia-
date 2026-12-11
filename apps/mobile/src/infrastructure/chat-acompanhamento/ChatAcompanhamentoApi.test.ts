import { describe, expect, it, vi } from 'vitest';

import { ChatAcompanhamentoApi, ConversaIndisponivelError } from './ChatAcompanhamentoApi';
import type { ChatPushNotifications } from './ChatPushNotifications';

vi.mock('../../application/auth/AuthSession', () => ({ NotAuthenticatedError: class extends Error {} }));

const baseUrl = 'https://api.example.test/api/v1';

describe('ChatAcompanhamentoApi', () => {
  it('trata 404 como conversa indisponível', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ message: 'x' }), { status: 404 }));
    const api = new ChatAcompanhamentoApi(baseUrl, async () => 'token', fetchFn);
    await expect(api.consultar('aluno', 'vinculo-1')).rejects.toBeInstanceOf(ConversaIndisponivelError);
  });

  it('trata 403 como conversa indisponível', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ message: 'x' }), { status: 403 }));
    const api = new ChatAcompanhamentoApi(baseUrl, async () => 'token', fetchFn);
    await expect(api.consultar('aluno', 'vinculo-1')).rejects.toBeInstanceOf(ConversaIndisponivelError);
  });

  it('delega a revogação do push e a abertura da notificação; sem push, não faz nada', async () => {
    const push = { revogarAntesDoLogout: vi.fn(async () => undefined), aoAbrirNotificacao: vi.fn() } as unknown as ChatPushNotifications;
    const api = new ChatAcompanhamentoApi(baseUrl, async () => 'token', vi.fn(), push);
    const abrir = vi.fn();
    await api.revogarPushAntesDoLogout();
    api.aoAbrirNotificacao(abrir);
    expect(push.revogarAntesDoLogout).toHaveBeenCalledTimes(1);
    expect(push.aoAbrirNotificacao).toHaveBeenCalledWith(abrir);

    const semPush = new ChatAcompanhamentoApi(baseUrl, async () => 'token', vi.fn());
    await expect(semPush.revogarPushAntesDoLogout()).resolves.toBeUndefined();
    expect(() => semPush.aoAbrirNotificacao(abrir)).not.toThrow();
  });
});
