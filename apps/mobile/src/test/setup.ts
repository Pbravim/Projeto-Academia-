import Module from 'node:module';

import { vi } from 'vitest';

process.env.TZ = 'UTC';

// Metro resolve `require('x.png')` para um id de asset; no Node, o require nativo tentaria
// executar a imagem. Assim módulos de mídia (exerciseMedia, gifAssets, thumbAssets) carregam
// em qualquer teste, sem mock local (#119).
const extensoes = (Module as unknown as { _extensions: Record<string, (m: { exports: unknown }, f: string) => void> })._extensions;
for (const ext of ['.png', '.jpg', '.jpeg', '.gif', '.webp']) {
  extensoes[ext] = (modulo, arquivo) => { modulo.exports = arquivo; };
}

// Node cannot load these native bindings when a test imports the relationship card.
vi.mock('@react-native-community/datetimepicker', () => ({ default: () => null }));
// The relationship card also reaches the protected photo viewer (#95), which writes a temporary cache file.
vi.mock('expo-file-system', () => ({
  Paths: { cache: {} },
  File: class {
    uri = 'cache://test';
    exists = false;
    create() {}
    write() {}
    delete() {}
  },
}));
vi.mock('expo-image', () => ({ Image: () => null }));
// O pacote de ícones carrega expo-font e react-native de verdade; quem confere ícone faz o próprio mock.
vi.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
vi.mock('expo-network', () => ({
  getNetworkStateAsync: vi.fn(async () => ({ isConnected: true, isInternetReachable: true })),
  addNetworkStateListener: vi.fn(() => ({ remove: vi.fn() })),
}));

// React act() needs this flag to recognize the testing environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
