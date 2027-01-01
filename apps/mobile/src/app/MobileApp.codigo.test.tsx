import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { MobileApp } from './MobileApp';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Image: host('Image'), Pressable: host('Pressable'),
  StyleSheet: { create: (s: unknown) => s },
  BackHandler: { addEventListener: () => ({ remove: () => {} }) },
}));
vi.mock('expo-status-bar', () => ({ StatusBar: host('StatusBar') }));
vi.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: { children: ReactNode }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('expo-sqlite/kv-store', () => ({ Storage: { getItem: async () => null } }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: host('Ionicons') }));
vi.mock('../bootstrap/mobileDependencies', () => ({
  mobileDependencies: {
    logger: {},
    baixarTodasMidias: { execute: async () => {} },
    backup: { chat: { aoAbrirNotificacao: () => {} } },
    exerciseCatalog: {},
    treinos: { list: {}, detail: {}, plano: {}, codigos: {} },
    sessao: {}, peso: {}, dashboard: {},
  },
}));
vi.mock('../infrastructure/logging/registerGlobalErrorHandler', () => ({ registerGlobalErrorHandler: () => () => {} }));
vi.mock('../ui/convites-acompanhamento/EntradaConvite', () => ({ EntradaConvite: host('EntradaConvite') }));
vi.mock('../ui/exercises/ExerciseCatalogFeature', () => ({ ExerciseCatalogFeature: host('ExerciseCatalogFeature') }));
vi.mock('../ui/historico/HistoricoExercicioView', () => ({ HistoricoExercicioView: host('HistoricoExercicioView') }));
vi.mock('../ui/perfil/PerfilFeature', () => ({ PerfilFeature: host('PerfilFeature') }));
vi.mock('../ui/prescricoes/PrescricoesRecebidas', () => ({ PrescricoesRecebidas: host('PrescricoesRecebidas') }));
vi.mock('../ui/treinos/TreinoFeature', () => ({ TreinoFeature: host('TreinoFeature') }));
vi.mock('../ui/sessao/SessaoFeature', () => ({ SessaoFeature: host('SessaoFeature') }));
vi.mock('../ui/dashboard/DashboardFeature', () => ({ DashboardFeature: host('DashboardFeature') }));
vi.mock('../ui/perfil/hooks/usePerfilController', () => ({ PERFIL_NOME_KEY: 'n', PERFIL_FOTO_KEY: 'f' }));
vi.mock('../ui/treinos/codigo/codigosDaAba', () => ({ codigosDaAba: () => ({ marca: 'codigos' }) }));
vi.mock('../ui/treinos/codigo/EntrarNaContaParaCodigo', () => ({ EntrarNaContaParaCodigo: host('Entrar') }));
vi.mock('../ui/treinos/codigo/EntradaLinkTreino', () => ({ EntradaLinkTreino: host('EntradaLinkTreino') }));
vi.mock('../ui/shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(colors), useTheme: () => colors, useThemeProvider: () => colors };
});
vi.mock('../ui/shared/i18n', () => ({
  LocaleProvider: ({ children }: { children: ReactNode }) => children,
  useT: () => (key: string) => key,
}));

describe('MobileApp — link de treino', () => {
  it('leva à aba Treinos com o link, até ele ser consumido', async () => {
    let r!: ReactTestRenderer;
    await act(async () => { r = TestRenderer.create(createElement(MobileApp)); });
    const entrada = () => r.root.find((n) => n.type === 'EntradaLinkTreino');
    const treinos = () => r.root.find((n) => n.type === 'TreinoFeature');

    await act(async () => { entrada().props.onLink({ codigo: 'ABCDEF23', id: 1 }); });

    expect(treinos().props.linkDeTreino).toEqual({ codigo: 'ABCDEF23', id: 1 });
    expect(treinos().props.codigos).toEqual({ marca: 'codigos' });
    await act(async () => { treinos().props.consumirLinkDeTreino(); });
    expect(treinos().props.linkDeTreino).toBeUndefined();
    await act(async () => { r.unmount(); });
  });
});
