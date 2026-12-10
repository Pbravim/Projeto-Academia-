import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ChatPushNotifications } from './ChatPushNotifications';

const deps = vi.hoisted(() => ({
  secure: new Map<string, string>(), responseHandler: undefined as ((response: never) => void) | undefined,
  getExpoToken: vi.fn(async () => ({ data: 'ExponentPushToken[fixtureInventada123]' })),
  getLastResponse: vi.fn(async () => null as unknown),
  platform: 'android', permission: 'granted', projectId: 'eas-project-fixture',
}));

vi.mock('expo-constants', () => ({ default: { get easConfig() { return { projectId: deps.projectId }; } } }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async (key: string) => deps.secure.get(key) ?? null),
  setItemAsync: vi.fn(async (key: string, value: string) => { deps.secure.set(key, value); }),
}));
vi.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  addNotificationResponseReceivedListener: vi.fn((handler: (response: never) => void) => { deps.responseHandler = handler; return { remove: vi.fn() }; }),
  getLastNotificationResponseAsync: deps.getLastResponse,
  getPermissionsAsync: vi.fn(async () => ({ status: deps.permission })),
  requestPermissionsAsync: vi.fn(async () => ({ status: deps.permission })),
  getExpoPushTokenAsync: deps.getExpoToken,
  setNotificationChannelAsync: vi.fn(),
}));
vi.mock('react-native', () => ({ AppState: { addEventListener: vi.fn(() => ({ remove: vi.fn() })) }, Platform: { get OS() { return deps.platform; } } }));

describe('Registro de notificações do chat', () => {
  beforeEach(() => {
    deps.secure.clear(); deps.getExpoToken.mockClear(); deps.getLastResponse.mockReset().mockResolvedValue(null);
    deps.platform = 'android'; deps.permission = 'granted'; deps.projectId = 'eas-project-fixture';
  });

  it('reassocia a instalação à conta atual, sem conteúdo ou identificadores no registro', async () => {
    let conta: string | null = 'conta-A';
    const enviar = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    const push = new ChatPushNotifications('https://api.example.test', async () => `token-${conta}`, () => conta, enviar);
    expect(await push.habilitar()).toBe(true);
    conta = 'conta-B';
    await push.sincronizarSePermitido();

    expect(enviar).toHaveBeenCalledTimes(2);
    expect(enviar.mock.calls.map((call) => call[1]?.method)).toEqual(['PUT', 'PUT']);
    expect(enviar.mock.calls[0][1]?.headers).toMatchObject({ Authorization: 'Bearer token-conta-A' });
    expect(enviar.mock.calls[1][1]?.headers).toMatchObject({ Authorization: 'Bearer token-conta-B' });
    const firstBody = JSON.parse(String(enviar.mock.calls[0][1]?.body)) as { token: string };
    const secondBody = JSON.parse(String(enviar.mock.calls[1][1]?.body)) as { token: string };
    expect(firstBody).toEqual({ token: 'ExponentPushToken[fixtureInventada123]' });
    expect(secondBody).toEqual(firstBody);
    expect(enviar.mock.calls[0][0]).toBe(enviar.mock.calls[1][0]);
    expect(String(enviar.mock.calls[0][0])).toMatch(/\/dispositivos\/[0-9a-f-]{36}$/);
  });

  it('descarta o token atrasado da conta anterior antes de enviá-lo ao servidor', async () => {
    let conta: string | null = 'conta-A';
    let concluir!: (value: { data: string }) => void;
    deps.getExpoToken.mockReturnValueOnce(new Promise((resolve) => { concluir = resolve; }));
    const enviar = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    const push = new ChatPushNotifications('https://api.example.test', async () => `token-${conta}`, () => conta, enviar);
    const habilitar = push.habilitar();
    await vi.waitFor(() => expect(deps.getExpoToken).toHaveBeenCalled());
    conta = 'conta-B';
    concluir({ data: 'ExponentPushToken[fixtureInventada123]' });
    expect(await habilitar).toBe(false);
    expect(enviar).not.toHaveBeenCalled();
    await push.sincronizarSePermitido();
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(enviar.mock.calls[0][1]?.headers).toMatchObject({ Authorization: 'Bearer token-conta-B' });
  });

  it('aceita toque genérico uma vez e solicita apenas a abertura do Perfil', async () => {
    const push = new ChatPushNotifications('https://api.example.test', async () => 'token-fake', () => 'conta-fake');
    const abrirPerfil = vi.fn();
    push.aoAbrirNotificacao(abrirPerfil);
    const resposta = {
      notification: { request: { identifier: 'response-fake', content: { data: { type: 'chat-message' } } } },
    };
    deps.responseHandler?.(resposta as never);
    deps.responseHandler?.(resposta as never);
    await vi.waitFor(() => expect(abrirPerfil).toHaveBeenCalledTimes(1));
    const outroPush = new ChatPushNotifications('https://api.example.test', async () => 'token-fake', () => 'conta-fake');
    const abrirPerfilDaRetomada = vi.fn();
    outroPush.aoAbrirNotificacao(abrirPerfilDaRetomada);
    await vi.waitFor(() => expect(deps.responseHandler).toBeDefined());
    deps.responseHandler?.(resposta as never);
    await Promise.resolve();
    expect(abrirPerfil).toHaveBeenCalledTimes(1);
    expect(abrirPerfilDaRetomada).not.toHaveBeenCalled();
    expect(JSON.stringify(resposta.notification.request.content.data)).toBe('{"type":"chat-message"}');
  });

  it('retoma toque recebido com o app fechado sem abrir conversa por ID', async () => {
    const resposta = {
      notification: { request: { identifier: 'response-frio-fake', content: { data: { type: 'chat-message' } } } },
    };
    deps.getLastResponse.mockResolvedValueOnce(resposta);
    const push = new ChatPushNotifications('https://api.example.test', async () => 'token-fake', () => 'conta-fake');
    const abrirPerfil = vi.fn();

    push.aoAbrirNotificacao(abrirPerfil);

    await vi.waitFor(() => expect(abrirPerfil).toHaveBeenCalledTimes(1));
    expect(JSON.stringify(resposta.notification.request.content.data)).toBe('{"type":"chat-message"}');
    expect(deps.secure.get('chat-push-last-response-id')).toContain('response-frio-fake');
  });

  it('não registra sem conta ou permissão e não solicita canal Android na plataforma web', async () => {
    const enviar = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    const semConta = new ChatPushNotifications('https://api.example.test', async () => 'token-fake', () => null, enviar);
    expect(await semConta.habilitar()).toBe(false);
    expect(enviar).not.toHaveBeenCalled();

    deps.permission = 'denied';
    const semPermissao = new ChatPushNotifications('https://api.example.test', async () => 'token-fake', () => 'conta-fake', enviar);
    expect(await semPermissao.habilitar()).toBe(false);
    expect(enviar).not.toHaveBeenCalled();

    deps.platform = 'web';
    const web = new ChatPushNotifications('https://api.example.test', async () => 'token-fake', () => 'conta-fake', enviar);
    expect(await web.habilitar()).toBe(false);
    expect(enviar).not.toHaveBeenCalled();
  });

  it('revoga o registro com a credencial vigente antes do logout local', async () => {
    const enviar = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    const conta: string | null = 'conta-fake';
    const push = new ChatPushNotifications('https://api.example.test', async () => `token-${conta}`, () => conta, enviar);
    expect(await push.habilitar()).toBe(true);
    await push.revogarAntesDoLogout();

    expect(enviar).toHaveBeenCalledTimes(2);
    expect(enviar.mock.calls[1][1]).toMatchObject({ method: 'DELETE', headers: { Authorization: 'Bearer token-conta-fake' } });
  });
});
