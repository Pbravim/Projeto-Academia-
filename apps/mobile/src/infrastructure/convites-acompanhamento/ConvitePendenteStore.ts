import * as SecureStore from 'expo-secure-store';

const KEY = 'convite-acompanhamento.pendente';
const MAX_AGE_MS = 72 * 3_600_000;
const tokenPattern = /^[a-f0-9]{64}$/;

export function tokenDoLink(url: string | null): string | null {
  return url?.match(/^academia:\/\/convite#token=([a-f0-9]{64})$/)?.[1] ?? null;
}

export const convitePendenteStore = {
  async carregar(): Promise<string | null> {
    if (!(await SecureStore.isAvailableAsync())) return null;
    const raw = await SecureStore.getItemAsync(KEY);
    if (!raw) return null;
    const [token, openedAt] = raw.split(':');
    const idade = Date.now() - Number(openedAt);
    if (tokenPattern.test(token) && idade >= 0 && idade < MAX_AGE_MS) return token;
    await SecureStore.deleteItemAsync(KEY);
    return null;
  },

  async salvar(token: string): Promise<void> {
    if (await SecureStore.isAvailableAsync()) {
      await SecureStore.setItemAsync(KEY, `${token}:${Date.now()}`, {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
    }
  },

  async descartar(): Promise<void> {
    if (await SecureStore.isAvailableAsync()) await SecureStore.deleteItemAsync(KEY);
  },
};
