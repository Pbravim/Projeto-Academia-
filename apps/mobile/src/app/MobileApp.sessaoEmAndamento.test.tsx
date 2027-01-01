import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { MobileApp } from './MobileApp';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
const iniciar = vi.hoisted(() => vi.fn(async () => ({})));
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
    backup: { chat: { aoAbrirNotificacao: () => {} }, session: {} },
    exerciseCatalog: {}, treinos: { list: {}, detail: {}, plano: {} }, sessao: { feature: { iniciarSessao: { execute: iniciar } } },
    peso: {}, dashboard: {},
  },
}));
vi.mock('../infrastructure/logging/registerGlobalErrorHandler', () => ({ registerGlobalErrorHandler: () => () => {} }));
vi.mock('../ui/convites-acompanhamento/EntradaConvite', () => ({ EntradaConvite: () => null }));
vi.mock('../ui/exercises/ExerciseCatalogFeature', () => ({ ExerciseCatalogFeature: () => null }));
vi.mock('../ui/historico/HistoricoExercicioView', () => ({ HistoricoExercicioView: () => null }));
vi.mock('../ui/perfil/PerfilFeature', () => ({ PerfilFeature: () => null }));
vi.mock('../ui/personal/PersonalCard', () => ({ PersonalCard: () => null }));
vi.mock('../ui/plano/CicloDaSemanaProvider', () => ({ CicloDaSemanaProvider: ({ children }: { children: ReactNode }) => children }));
vi.mock('../ui/prescricoes/PrescricoesRecebidas', () => ({ PrescricoesRecebidas: () => null }));
vi.mock('../ui/treinos/TreinoFeature', () => ({ TreinoFeature: host('TreinoFeature') }));
vi.mock('../ui/sessao/SessaoFeature', () => ({ SessaoFeature: host('SessaoFeature') }));
vi.mock('../ui/dashboard/DashboardFeature', () => ({ DashboardFeature: () => null }));
vi.mock('../ui/perfil/hooks/usePerfilController', () => ({ PERFIL_NOME_KEY: 'n', PERFIL_FOTO_KEY: 'f' }));
vi.mock('../ui/shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(colors), useTheme: () => colors, useThemeProvider: () => colors };
});
vi.mock('../ui/shared/i18n', () => ({
  LocaleProvider: ({ children }: { children: ReactNode }) => children, useT: () => (key: string) => key,
}));

async function montar() {
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(createElement(MobileApp)); });
  const no = (tipo: string) => r.root.find((n) => (n.type as unknown) === tipo);
  const aba = (nome: string) => r.root.find((n) => (n.type as unknown) === 'Pressable' && String(n.props.accessibilityLabel).startsWith(nome));
  return {
    no, aba,
    irPara: async (nome: string) => { await act(async () => { aba(nome).props.onPress(); }); },
    sinal: () => r.root.findAll((n) => (n.type as unknown) === 'View' && n.props.testID === 'aba-em-andamento'),
    fechar: async () => { await act(async () => { r.unmount(); }); },
  };
}

describe('MobileApp: sessão em andamento', () => {
  it('nas outras abas, a aba Sessão mostra e diz que há treino em andamento', async () => {
    const app = await montar();
    await act(async () => { app.no('SessaoFeature').props.onSessaoAtivaMudou(true); });
    expect(app.sinal()).toHaveLength(0);

    await app.irPara('tabs.treinos');
    expect(app.sinal()).toHaveLength(1);
    expect(app.aba('tabs.sessao').props.accessibilityLabel).toBe('tabs.sessao, tabs.sessaoEmAndamento');

    await act(async () => { app.no('SessaoFeature').props.onSessaoAtivaMudou(false); });
    expect(app.sinal()).toHaveLength(0);
    expect(app.aba('tabs.sessao').props.accessibilityLabel).toBe('tabs.sessao');
    await app.fechar();
  });

  it('começar pelo detalhe do treino inicia a sessão e abre a aba Sessão', async () => {
    const app = await montar();
    await app.irPara('tabs.treinos');
    await act(async () => { await app.no('TreinoFeature').props.onComecarTreino('t1'); });
    expect(iniciar).toHaveBeenCalledWith('t1');
    expect(app.aba('tabs.sessao').props.accessibilityState).toEqual({ selected: true });
    await app.fechar();
  });
});
