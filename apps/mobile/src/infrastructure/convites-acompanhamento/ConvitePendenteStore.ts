import * as SecureStore from 'expo-secure-store';

const KEY = 'convite-acompanhamento.pendente';
const MAX_AGE_MS = 72 * 3_600_000;
const tokenPattern = /^[a-f0-9]{64}$/;

export function tokenDoLink(url: string | null): string | null {
  return url?.match(/^academia:\/\/convite#token=([a-f0-9]{64})$/)?.[1] ?? null;
}

async function salvarRegistro(registro: string): Promise<void> {
  if (await SecureStore.isAvailableAsync()) {
    await SecureStore.setItemAsync(KEY, registro, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
  }
}

export const convitePendenteStore = {
  async carregar(): Promise<string | null> {
    if (!(await SecureStore.isAvailableAsync())) return null;
    const raw = await SecureStore.getItemAsync(KEY);
    if (!raw) return null;
    const [token, instante, tipo] = raw.split(':');
    const idade = Date.now() - Number(instante);
    // Depois do prazo, dê ao app tempo para consultar e exibir a expiração do servidor.
    if (tokenPattern.test(token) && idade < MAX_AGE_MS && (tipo === 'espera' || idade >= 0)) return token;
    await SecureStore.deleteItemAsync(KEY);
    return null;
  },

  async salvar(token: string): Promise<void> {
    await salvarRegistro(`${token}:${Date.now()}`);
  },

  async salvarEspera(token: string, expiraEm: string): Promise<void> {
    await salvarRegistro(`${token}:${Date.parse(expiraEm)}:espera`);
  },

  async descartar(): Promise<void> {
    if (await SecureStore.isAvailableAsync()) await SecureStore.deleteItemAsync(KEY);
  },
};
