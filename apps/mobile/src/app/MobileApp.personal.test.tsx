import { createElement, type ReactElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';

import { MobileApp } from './MobileApp';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
const fonte = vi.hoisted(() => {
  const situacao = { ativos: [{ vinculoId: 'v1', nome: 'Marina' }], temOuTeve: true };
  return { atual: () => situacao, acompanhar: () => () => {}, atualizar: vi.fn(async () => {}) };
});
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Image: host('Image'), Pressable: host('Pressable'),
  StyleSheet: { create: (s: unknown) => s }, BackHandler: { addEventListener: () => ({ remove: () => {} }) },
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
    logger: {}, baixarTodasMidias: { execute: async () => {} },
    backup: {
      chat: { aoAbrirNotificacao: () => {} }, convites: {}, prescricoesRecebidas: {}, session: {}, situacaoDoPersonal: fonte,
      sessaoNormalDaFicha: { iniciar: async () => {}, ativaId: async () => null },
    },
    exerciseCatalog: {}, treinos: { list: {}, detail: {}, plano: {} }, sessao: {}, peso: {}, dashboard: {},
  },
}));
vi.mock('../infrastructure/logging/registerGlobalErrorHandler', () => ({ registerGlobalErrorHandler: () => () => {} }));
vi.mock('../ui/convites-acompanhamento/EntradaConvite', () => ({ EntradaConvite: host('EntradaConvite') }));
vi.mock('../ui/exercises/ExerciseCatalogFeature', () => ({ ExerciseCatalogFeature: host('ExerciseCatalogFeature') }));
vi.mock('../ui/historico/HistoricoExercicioView', () => ({ HistoricoExercicioView: host('HistoricoExercicioView') }));
vi.mock('../ui/perfil/PerfilFeature', () => ({ PerfilFeature: host('PerfilFeature') }));
vi.mock('../ui/personal/PersonalCard', () => ({ PersonalCard: host('PersonalCard') }));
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
  LocaleProvider: ({ children }: { children: ReactNode }) => children, useT: () => (key: string) => key,
}));

it('a situação do personal chega ao cartão da Sessão e às entradas dos Treinos', async () => {
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(createElement(MobileApp)); });
  const no = (tipo: string) => r.root.find((n) => (n.type as unknown) === tipo);

  const mostrar = vi.fn();
  const cartao = (no('SessaoFeature').props.cartaoDoPersonal as (m: () => void) => ReactElement<Record<string, never>>)(mostrar);
  expect(cartao.props.personais).toEqual([{ vinculoId: 'v1', nome: 'Marina' }]);
  (cartao.props.sessaoNormal as { abrir: () => void }).abrir();
  expect(mostrar).toHaveBeenCalledTimes(1);

  // Convite aceito: confere na hora, sem esperar o intervalo.
  await act(async () => { no('EntradaConvite').props.aoVincular(); });
  expect(fonte.atualizar).toHaveBeenLastCalledWith(true);

  const aba = r.root.find((n) => (n.type as unknown) === 'Pressable' && n.props.accessibilityLabel === 'tabs.treinos');
  await act(async () => { aba.props.onPress(); });
  expect((no('TreinoFeature').props.fichasRecebidas as ReactElement<{ visivel: boolean }>).props.visivel).toBe(true);
  await act(async () => { r.unmount(); });
});
