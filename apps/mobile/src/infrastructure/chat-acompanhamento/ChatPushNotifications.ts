import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { generateId } from '../../shared/utils/generateId';

const INSTALLATION_KEY = 'chat-push-installation-id';
const LAST_RESPONSE_KEY = 'chat-push-last-response-id';
const CHAT_ROUTE = '/chat-acompanhamento/dispositivos/';

export class ChatPushNotifications {
  private serial: Promise<void> = Promise.resolve();
  private serialResposta: Promise<void> = Promise.resolve();
  private readonly respostasProcessadas = new Set<string>();
  private onOpen?: () => void;
  private pendingResponse?: Notifications.NotificationResponse;

  constructor(
    private readonly baseUrl: string,
    private readonly getAccessToken: () => Promise<string>,
    private readonly accountId: () => string | null,
    private readonly fetchFn: typeof fetch = fetch,
  ) {
    Notifications.addNotificationResponseReceivedListener((response) => { void this.receberResposta(response); });
    void Notifications.getLastNotificationResponseAsync().then((response) => response && this.receberResposta(response));
  }

  async habilitar(): Promise<boolean> {
    if (Platform.OS === 'web' || !this.accountId()) return false;
    if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('chat-message', {
      name: 'Mensagens do chat', importance: Notifications.AndroidImportance.DEFAULT, vibrationPattern: [0, 150],
    });
    let permission = await Notifications.getPermissionsAsync();
    if (permission.status !== 'granted') permission = await Notifications.requestPermissionsAsync();
    if (permission.status !== 'granted') return false;
    return this.enfileirarRegistro();
  }

  async sincronizarSePermitido() {
    if (Platform.OS === 'web' || !this.accountId()) return false;
    if ((await Notifications.getPermissionsAsync()).status !== 'granted') return false;
    return this.enfileirarRegistro();
  }

  async revogarAntesDoLogout() {
    const account = this.accountId();
    if (!account) return;
    const installationId = await SecureStore.getItemAsync(INSTALLATION_KEY);
    if (!installationId) return;
    const token = await this.getAccessToken();
    if (this.accountId() !== account) return;
    await Promise.race([
      this.fetchFn(`${this.baseUrl}${CHAT_ROUTE}${installationId}`, {
        method: 'DELETE', headers: { Authorization: `Bearer ${token}` },
      }).then(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, 1500)),
    ]);
  }

  aoAbrirNotificacao(onOpen: () => void) {
    this.onOpen = onOpen;
    if (this.pendingResponse) {
      this.pendingResponse = undefined;
      onOpen();
    }
  }

  private enfileirarRegistro() {
    const solicitadaPor = this.accountId();
    this.serial = this.serial.catch(() => undefined).then(async () => {
      const account = this.accountId();
      if (!account || account !== solicitadaPor) return;
      const installationId = await this.instalacaoId();
      const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
      if (!projectId || this.accountId() !== account) return;
      const expoToken = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
      if (this.accountId() !== account) return;
      const accessToken = await this.getAccessToken();
      if (this.accountId() !== account) return;
      const response = await this.fetchFn(`${this.baseUrl}${CHAT_ROUTE}${installationId}`, {
        method: 'PUT', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: expoToken }),
      });
      if (!response.ok) throw new Error('Push registration failed');
    });
    return this.serial.then(() => this.accountId() === solicitadaPor);
  }

  private async instalacaoId() {
    let id = await SecureStore.getItemAsync(INSTALLATION_KEY);
    if (!id) {
      id = generateId();
      await SecureStore.setItemAsync(INSTALLATION_KEY, id);
    }
    return id;
  }

  private receberResposta(response: Notifications.NotificationResponse) {
    const data = response.notification.request.content.data as { type?: unknown };
    if (data.type !== 'chat-message') return Promise.resolve();
    const responseId = response.notification.request.identifier;
    if (this.respostasProcessadas.has(responseId)) return Promise.resolve();
    this.respostasProcessadas.add(responseId);
    if (this.respostasProcessadas.size > 32) {
      const maisAntiga = this.respostasProcessadas.values().next().value as string | undefined;
      if (maisAntiga) this.respostasProcessadas.delete(maisAntiga);
    }
    this.serialResposta = this.serialResposta.catch(() => undefined).then(async () => {
      const armazenadas = await SecureStore.getItemAsync(LAST_RESPONSE_KEY);
      let ids: string[] = [];
      try {
        const parsed: unknown = armazenadas ? JSON.parse(armazenadas) : [];
        if (Array.isArray(parsed)) ids = parsed.filter((id): id is string => typeof id === 'string');
        else if (typeof parsed === 'string') ids = [parsed];
      } catch {
        if (armazenadas) ids = [armazenadas];
      }
      if (ids.includes(responseId)) return;
      await SecureStore.setItemAsync(LAST_RESPONSE_KEY, JSON.stringify([...ids, responseId].slice(-32)));
      const callback = this.onOpen;
      if (callback) callback();
      else this.pendingResponse = response;
    });
    return this.serialResposta;
  }
}
