import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ChatPushNotifications } from './ChatPushNotifications';

const deps = vi.hoisted(() => ({
  secure: new Map<string, string>(), responseHandler: undefined as ((response: never) => void) | undefined,
  getLastResponse: vi.fn(async () => null as unknown),
}));

vi.mock('expo-constants', () => ({ default: { easConfig: { projectId: 'eas-project-fixture' } } }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async (key: string) => deps.secure.get(key) ?? null),
  setItemAsync: vi.fn(async (key: string, value: string) => { deps.secure.set(key, value); }),
}));
vi.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  addNotificationResponseReceivedListener: vi.fn((handler: (response: never) => void) => { deps.responseHandler = handler; return { remove: vi.fn() }; }),
  getLastNotificationResponseAsync: deps.getLastResponse,
}));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));

const CHAVE = 'chat-push-last-response-id';
const resposta = (identifier: string, type: unknown = 'chat-message') => ({
  notification: { request: { identifier, content: { data: { type } } } },
}) as never;

function criar() {
  return new ChatPushNotifications('https://api.example.test', async () => 'token-fake', () => 'conta-fake');
}

describe('Respostas a notificações do chat', () => {
  beforeEach(() => {
    deps.secure.clear(); deps.responseHandler = undefined; deps.getLastResponse.mockReset().mockResolvedValue(null);
  });

  it('guarda o toque que chega antes do Perfil assinar e o entrega uma vez ao assinar', async () => {
    const push = criar();
    deps.responseHandler?.(resposta('r-1'));
    await vi.waitFor(() => expect(deps.secure.get(CHAVE)).toBe(JSON.stringify(['r-1'])));

    const abrir = vi.fn();
    push.aoAbrirNotificacao(abrir);
    expect(abrir).toHaveBeenCalledTimes(1);
    push.aoAbrirNotificacao(abrir);
    expect(abrir).toHaveBeenCalledTimes(1);
  });

  it('ignora notificações que não são do chat', async () => {
    const push = criar();
    const abrir = vi.fn();
    push.aoAbrirNotificacao(abrir);
    deps.responseHandler?.(resposta('r-outro', 'lembrete'));
    await Promise.resolve();
    expect(deps.secure.has(CHAVE)).toBe(false);
    expect(abrir).not.toHaveBeenCalled();
  });

  it('lê o formato antigo (um único id) e um valor ilegível sem repetir o toque já tratado', async () => {
    deps.secure.set(CHAVE, JSON.stringify('r-antigo'));
    const push = criar();
    const abrir = vi.fn();
    push.aoAbrirNotificacao(abrir);
    deps.responseHandler?.(resposta('r-antigo'));
    deps.responseHandler?.(resposta('r-novo'));
    await vi.waitFor(() => expect(deps.secure.get(CHAVE)).toBe(JSON.stringify(['r-antigo', 'r-novo'])));
    expect(abrir).toHaveBeenCalledTimes(1);

    deps.secure.set(CHAVE, 'r-legado-nao-json');
    const outro = criar();
    const abrirOutro = vi.fn();
    outro.aoAbrirNotificacao(abrirOutro);
    deps.responseHandler?.(resposta('r-legado-nao-json'));
    deps.responseHandler?.(resposta('r-seguinte'));
    await vi.waitFor(() => expect(deps.secure.get(CHAVE)).toBe(JSON.stringify(['r-legado-nao-json', 'r-seguinte'])));
    expect(abrirOutro).toHaveBeenCalledTimes(1);
  });

  it('descarta o id mais antigo da memória depois de 32 respostas', async () => {
    const push = criar();
    const abrir = vi.fn();
    push.aoAbrirNotificacao(abrir);
    for (let i = 0; i < 33; i += 1) deps.responseHandler?.(resposta(`r-${i}`));
    await vi.waitFor(() => expect(abrir).toHaveBeenCalledTimes(33));
    const guardados = JSON.parse(deps.secure.get(CHAVE)!) as string[];
    expect(guardados).toHaveLength(32);
    expect(guardados[0]).toBe('r-1');

    deps.responseHandler?.(resposta('r-0'));
    await vi.waitFor(() => expect(abrir).toHaveBeenCalledTimes(34));
  });
});
