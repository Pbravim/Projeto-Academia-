import type { ExerciseSyncRow } from '@academia/contracts';
import { beforeAll, expect, it, vi } from 'vitest';

/**
 * #297: o grafo do app liga o repositório de exercícios ao disco. Sem essa ligação, o sync não reconheceria os arquivos
 * deste aparelho, e nenhum outro teste acusaria.
 */

const AQUI = 'file:///docs/exercises/meu_local.mp4';
const FORA = 'file:///docs/exercises/meu_local-1000-a.mp4';

const estado = vi.hoisted(() => ({
  gravacoes: [] as { sql: string; params: readonly unknown[] }[],
  gravada: null as string | null,
  repositorios: [] as { applyServerRows(linhas: unknown[]): Promise<void> }[],
}));

vi.mock('./databaseClient', () => ({
  databaseClient: {
    databaseFileName: 'academia.db', supportedSchemaVersion: 99,
    exec: async () => undefined,
    run: async (sql: string, params: readonly unknown[] = []) => { estado.gravacoes.push({ sql, params }); },
    runWithChanges: async () => 0,
    getFirst: async (sql: string) => {
      if (sql.includes('PRAGMA user_version')) return { user_version: 12 };
      if (sql.startsWith('SELECT media_local, catalog_version')) return { media_local: estado.gravada, catalog_version: 0 };
      return null;
    },
    getAll: async () => [],
    withTransaction: async (fn: () => Promise<unknown>) => fn(),
    getSetting: async () => null, setSetting: async () => undefined, close: async () => undefined, checkpointWal: async () => undefined,
  },
}));
vi.mock('../infrastructure/exercises/SQLiteExerciseRepository', async (original) => {
  const real = await original<typeof import('../infrastructure/exercises/SQLiteExerciseRepository')>();
  class SQLiteExerciseRepository extends real.SQLiteExerciseRepository {
    constructor(...args: ConstructorParameters<typeof real.SQLiteExerciseRepository>) {
      super(...args);
      estado.repositorios.push(this as never);
    }
  }
  return { ...real, SQLiteExerciseRepository };
});
vi.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(...partes: unknown[]) {
      this.uri = partes.map((p) => (typeof p === 'string' ? p : (p as { uri: string }).uri).replace(/\/+$/, '')).join('/');
    }
    get exists() { return this.uri === 'file:///docs/exercises/meu_local.mp4'; }
  }
  class Directory extends File { create() { /* já existe */ } list() { return []; } }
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

beforeAll(async () => { await import('./mobileDependencies'); }, 60_000);

/** Os caminhos `file://` que o repositório do app grava ao receber um exercício. */
async function receber(gravada: string | null, recebida: string): Promise<unknown[]> {
  expect(estado.repositorios).toHaveLength(1);
  estado.gravada = gravada;
  estado.gravacoes.length = 0;
  const linha: ExerciseSyncRow = {
    id: 'meu', name: 'Remada', normalizedName: 'remada', groupMuscle: 'Costas', category: 'Isolado', equipment: null, loadUnit: 'kg',
    isCustom: true, mediaOnline: null, mediaLocal: recebida, musculoAlvo: null, movementPattern: null, stabilizers: null,
    executionType: null, nameVariations: null, primaryEquipment: null, secondaryEquipment: null, catalogVersion: 0,
    trackingType: null, createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z', deletedAt: null,
  };
  await estado.repositorios[0].applyServerRows([linha]);
  const insercao = estado.gravacoes.find((g) => g.sql.includes('INSERT INTO exercises') && g.params[0] === 'meu')!;
  // O último parâmetro é o valor lido antes, só para comparar.
  return insercao.params.slice(0, -1).filter((p) => String(p).startsWith('file://'));
}

it('o repositório do app reconhece o arquivo que existe aqui', async () => {
  expect(await receber(null, AQUI)).toEqual([AQUI]);
});

it('o repositório do app não adota o que só existe em outro aparelho, nem mantém um caminho quebrado', async () => {
  expect(await receber(null, FORA)).toEqual([]);
  expect(await receber(FORA, FORA)).toEqual([]);
});
