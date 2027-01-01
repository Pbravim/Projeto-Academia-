import { createElement, type ReactElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { AreaSeguraContext } from '../ui/shared/areaSegura';
import { JanelaDoApp } from '../ui/shared/components/JanelaDoApp';

import { MobileApp } from './MobileApp';

/** As faixas de cima e de baixo de uma janela têm as medidas das do app: abrir uma não muda a moldura da tela. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Image: host('Image'), Pressable: host('Pressable'), Modal: host('Modal'),
  KeyboardAvoidingView: host('KeyboardAvoidingView'), StyleSheet: { create: (s: unknown) => s },
  BackHandler: { addEventListener: () => ({ remove: () => {} }) },
}));
vi.mock('expo-status-bar', () => ({ StatusBar: host('StatusBar') }));
vi.mock('react-native-safe-area-context', () => ({
  SafeAreaProvider: ({ children }: { children: ReactNode }) => children,
  useSafeAreaInsets: () => ({ top: 30, bottom: 20, left: 0, right: 0 }),
}));
vi.mock('expo-sqlite/kv-store', () => ({ Storage: { getItem: async () => null } }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: host('Ionicons') }));
vi.mock('../bootstrap/mobileDependencies', () => ({
  mobileDependencies: {
    logger: {},
    baixarTodasMidias: { execute: async () => {} },
    backup: { chat: { aoAbrirNotificacao: () => {} } },
    exerciseCatalog: {},
    treinos: { list: {}, detail: {}, plano: {} },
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
vi.mock('../ui/shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(colors), useTheme: () => colors, useThemeProvider: () => colors };
});
vi.mock('../ui/shared/i18n', () => ({
  LocaleProvider: ({ children }: { children: ReactNode }) => children,
  useT: () => (key: string) => key,
}));

let tela: ReactTestRenderer;
const montar = (elemento: ReactElement) => act(async () => { tela = TestRenderer.create(elemento); });
const estilo = (node: ReactTestInstance) => Object.assign({}, ...[node.props.style].flat().filter(Boolean)) as Record<string, number>;
const faixas = () => tela.root.findAll((node) => String(node.type) === 'View').map(estilo)
  .filter((s) => String(s.backgroundColor) === 'tabBar' && s.paddingTop !== undefined);

beforeEach(() => { vi.stubGlobal('__DEV__', false); });
afterEach(async () => { await act(async () => tela.unmount()); vi.unstubAllGlobals(); });

it('a janela repete as medidas do topo e da barra de abas do app', async () => {
  await montar(createElement(MobileApp));
  const [topoDoApp, abas] = faixas();
  await act(async () => tela.unmount());

  await montar(
    <AreaSeguraContext.Provider value={{ top: 30, bottom: 20 }}>
      <JanelaDoApp titulo="Medidas" onVoltar={vi.fn()}>{null}</JanelaDoApp>
    </AreaSeguraContext.Provider>,
  );
  const [janela, topo, rodape] = faixas();
  expect(janela.paddingTop + topo.paddingTop).toBe(topoDoApp.paddingTop);
  expect(janela.paddingBottom).toBe(abas.paddingBottom);
  expect(rodape).toMatchObject({ paddingHorizontal: abas.paddingHorizontal, paddingTop: abas.paddingTop });
});
