import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';

import { databaseClient } from '../bootstrap/databaseClient';
import { mobileDependencies } from '../bootstrap/mobileDependencies';

import { MobileApp } from './MobileApp';

/**
 * #277, a ligação inteira: o grafo de verdade (`mobileDependencies`) carrega os seeds reais num SQLite em
 * memória, e o aviso aparece no app já aberto. Só o que é nativo e o conteúdo das abas são falsos.
 */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
/** Segura a carga do catálogo até o app estar na tela. */
const carga = vi.hoisted(() => {
  let liberar = () => {};
  const liberada = new Promise<void>((resolve) => { liberar = resolve; });
  return { liberada, liberar: () => liberar() };
});

vi.mock('../bootstrap/databaseClient', async () => {
  const { createTestDatabase } = await import('../test/db-setup');
  const db = createTestDatabase();
  const transacao = db.withTransaction.bind(db);
  await db.run(
    `INSERT INTO exercises (id, name, normalized_name, group_muscle, category, load_unit, is_custom, created_at, updated_at, dirty)
     VALUES ('meu', 'Mesa Flexora', 'mesa flexora', 'Posterior', 'Isolado', 'kg', 1, '2026-12-01', '2026-12-01', 0)`,
  );
  return {
    databaseClient: Object.assign(db, {
      withTransaction: async (fn: () => Promise<unknown>) => { await carga.liberada; return transacao(fn); },
      getSetting: async (chave: string) =>
        (await db.getFirst<{ value: string }>('SELECT value FROM settings WHERE key = ?', [chave]))?.value ?? null,
      setSetting: (chave: string, valor: string) => db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [chave, valor]),
    }),
  };
});

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Image: host('Image'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (s: unknown) => s }, Platform: { OS: 'android' },
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => {} }) },
  BackHandler: { addEventListener: () => ({ remove: () => {} }) },
}));
vi.mock('expo-status-bar', () => ({ StatusBar: host('StatusBar') }));
vi.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: { children: ReactNode }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('expo-sqlite/kv-store', () => ({ Storage: { getItem: async () => null } }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: host('Ionicons') }));
vi.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {} }));
vi.mock('expo-constants', () => ({ default: {} }));
vi.mock('expo-notifications', () => ({
  addNotificationResponseReceivedListener: () => ({ remove: () => {} }), getLastNotificationResponseAsync: async () => null,
  getPermissionsAsync: async () => ({ status: 'denied' }), AndroidImportance: { DEFAULT: 3 },
}));
vi.mock('expo-sqlite', () => ({ openDatabaseAsync: vi.fn() }));
vi.mock('expo-sharing', () => ({}));
vi.mock('expo-document-picker', () => ({}));
vi.mock('expo-image-picker', () => ({}));
vi.mock('expo-video', () => ({}));
vi.mock('expo-image-manipulator', () => ({}));
vi.mock('expo-file-system', () => {
  class File { exists = false; uri = 'file:///fake'; }
  return { File, Directory: File, Paths: { document: 'file:///docs/', cache: 'file:///cache/' } };
});

vi.mock('../infrastructure/logging/registerGlobalErrorHandler', () => ({ registerGlobalErrorHandler: () => () => {} }));
vi.mock('../ui/convites-acompanhamento/EntradaConvite', () => ({ EntradaConvite: host('EntradaConvite') }));
vi.mock('../ui/exercises/ExerciseCatalogFeature', () => ({ ExerciseCatalogFeature: host('ExerciseCatalogFeature') }));
vi.mock('../ui/historico/HistoricoExercicioView', () => ({ HistoricoExercicioView: host('HistoricoExercicioView') }));
vi.mock('../ui/perfil/PerfilFeature', () => ({ PerfilFeature: host('PerfilFeature') }));
vi.mock('../ui/prescricoes/PrescricoesRecebidas', () => ({ PrescricoesRecebidas: host('PrescricoesRecebidas') }));
vi.mock('../ui/treinos/TreinoFeature', () => ({ TreinoFeature: host('TreinoFeature') }));
vi.mock('../ui/treinos/codigo/EntradaLinkTreino', () => ({ EntradaLinkTreino: host('EntradaLinkTreino') }));
vi.mock('../ui/sessao/SessaoFeature', () => ({ SessaoFeature: host('SessaoFeature') }));
vi.mock('../ui/dashboard/DashboardFeature', () => ({ DashboardFeature: host('DashboardFeature') }));
vi.mock('../ui/plano/CicloDaSemanaProvider', () => ({ CicloDaSemanaProvider: host('CicloDaSemanaProvider') }));
vi.mock('../ui/perfil/hooks/usePerfilController', () => ({ PERFIL_NOME_KEY: 'n', PERFIL_FOTO_KEY: 'f' }));
vi.mock('../ui/shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(colors), useTheme: () => colors, useThemeProvider: () => colors };
});
vi.mock('../ui/shared/i18n', () => ({
  LocaleProvider: ({ children }: { children: ReactNode }) => children,
  useT: () => (chave: string, v?: { antigo?: string; novo?: string }) => (v?.antigo ? `${chave}|${v.antigo}|${v.novo ?? ''}` : chave),
}));

vi.stubGlobal('__DEV__', false);
vi.stubGlobal('fetch', async () => { throw new TypeError('Network request failed'); });

let tela: ReactTestRenderer;
const aviso = () => tela.root.findAll((n) => String(n.type) === 'View' && n.props.testID === 'exercicios-renomeados');
const textosDoAviso = () => aviso()[0].findAll((n) => String(n.type) === 'Text').map((n) => n.props.children as string);
const abrir = () => act(async () => { tela = TestRenderer.create(createElement(MobileApp)); });

afterEach(async () => { await act(async () => tela.unmount()); });

it('a carga termina com o app aberto: o aviso aparece sem trocar de aba, e dispensado não volta ao reabrir', async () => {
  await abrir();
  expect(aviso()).toHaveLength(0);

  await act(async () => {
    carga.liberar();
    await vi.waitFor(async () => {
      expect(await databaseClient.getSetting('@seed/catalog-signature')).not.toBeNull();
    }, { timeout: 15_000 });
  });

  expect(textosDoAviso()).toEqual(['exercises.renomeado.aviso|Mesa Flexora|Mesa Flexora (2)', 'exercises.renomeado.dispensar']);

  await act(async () => {
    (aviso()[0].find((n) => String(n.type) === 'Pressable').props.onPress as () => void)();
  });
  expect(aviso()).toHaveLength(0);

  await act(async () => tela.unmount());
  await abrir();
  expect(aviso()).toHaveLength(0);
  expect(await databaseClient.getFirst(`SELECT name, nome_antes_do_catalogo FROM exercises WHERE id = 'meu'`))
    .toEqual({ name: 'Mesa Flexora (2)', nome_antes_do_catalogo: null });
}, 30_000);

it.each([
  ['renomear', () => mobileDependencies.exerciseCatalog.updateExercise.execute({ id: 'meu', name: 'Minha Mesa', groupMuscles: ['Posterior'], category: 'Isolado' })],
  ['excluir', () => mobileDependencies.exerciseCatalog.exerciseRepository.delete('meu')],
])('%s o exercício tira o aviso da tela na hora, sem trocar de aba', async (_nome, mexer) => {
  await databaseClient.run(`UPDATE exercises SET nome_antes_do_catalogo = 'Mesa Flexora' WHERE id = 'meu'`);
  await abrir();
  expect(aviso()).toHaveLength(1);

  await act(async () => { await mexer(); });

  expect(aviso()).toHaveLength(0);
});
