import { beforeEach, expect, it, vi } from 'vitest';

/**
 * #297: o grafo do app liga o catálogo ao reparo dos arquivos de mídia, e o repositório ao disco. Sem uma dessas
 * ligações o reparo não faria nada, e nenhum outro teste acusaria.
 */

const AQUI = 'file:///docs/exercises/meu_local.mp4';
const PERDIDA = 'file:///docs/exercises/meu_local-1000-a.mp4';

const estado = vi.hoisted(() => ({
  gravacoes: [] as { sql: string; params: readonly unknown[] }[],
  linhas: [] as unknown[],
}));

vi.mock('./databaseClient', () => ({
  databaseClient: {
    databaseFileName: 'academia.db', supportedSchemaVersion: 99,
    exec: async () => undefined,
    run: async () => undefined,
    runWithChanges: async (sql: string, params: readonly unknown[] = []) => { estado.gravacoes.push({ sql, params }); return 1; },
    getFirst: async (sql: string) => (sql.includes('PRAGMA user_version') ? { user_version: 12 } : null),
    getAll: async (sql: string) => (sql.includes('arquivo_local, media_local') ? estado.linhas : []),
    withTransaction: async (fn: () => Promise<unknown>) => fn(),
    getSetting: async () => null, setSetting: async () => undefined, close: async () => undefined, checkpointWal: async () => undefined,
  },
}));
vi.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(...partes: unknown[]) {
      this.uri = partes.map((p) => (typeof p === 'string' ? p : (p as { uri: string }).uri).replace(/\/+$/, '')).join('/');
    }
    get exists() { return this.uri === 'file:///docs/exercises/meu_local.mp4'; }
  }
  class Directory {
    exists = true;
    uri = '';
    constructor(...partes: unknown[]) { this.uri = new File(...partes).uri; }
    create() { /* já existe */ }
    list() { return [new File('file:///docs/exercises/meu_local.mp4')]; }
  }
  return { File, Directory, Paths: { document: 'file:///docs/', cache: 'file:///cache/' } };
});
vi.mock('react-native', () => ({ Platform: { OS: 'android' }, AppState: { addEventListener: () => ({ remove: () => undefined }) } }));
vi.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => undefined, deleteItemAsync: async () => undefined }));
vi.mock('expo-constants', () => ({ default: { easConfig: { projectId: 'project-fixture' } } }));
vi.mock('expo-notifications', () => ({
  addNotificationResponseReceivedListener: () => ({ remove: () => undefined }), getLastNotificationResponseAsync: async () => null,
  getPermissionsAsync: async () => ({ status: 'denied' }), AndroidImportance: { DEFAULT: 3 },
}));
vi.mock('expo-sqlite', () => ({ openDatabaseAsync: vi.fn() }));
vi.mock('expo-sharing', () => ({ isAvailableAsync: async () => false, shareAsync: vi.fn() }));
vi.mock('expo-document-picker', () => ({ getDocumentAsync: vi.fn() }));
vi.mock('expo-image-picker', () => ({ launchImageLibraryAsync: vi.fn() }));
vi.mock('expo-video', () => ({ createVideoPlayer: vi.fn() }));
vi.mock('expo-image-manipulator', () => ({ ImageManipulator: { manipulate: vi.fn() }, SaveFormat: { JPEG: 'jpeg' } }));

let reparar: () => Promise<string[]>;
beforeEach(async () => {
  reparar = (await import('./mobileDependencies')).mobileDependencies.exerciseCatalog.repararMidias!;
  estado.gravacoes.length = 0;
}, 60_000);

const gravados = () => estado.gravacoes.filter((g) => g.sql.includes('arquivo_local')).map((g) => g.params.slice(0, 3));

it('o catálogo do app religa o exercício ao arquivo que existe no disco', async () => {
  estado.linhas = [{ id: 'meu', arquivo_local: PERDIDA, media_local: PERDIDA, valido: 1 }];
  expect(await reparar()).toEqual([AQUI]);
  expect(gravados()).toEqual([[AQUI, 'meu', PERDIDA]]);
});

it('o caminho que só existe em outro aparelho não é adotado', async () => {
  estado.linhas = [{ id: 'meu2', arquivo_local: null, media_local: PERDIDA, valido: 0 }];
  expect(await reparar()).toEqual([]);
  expect(gravados()).toEqual([]);
});
