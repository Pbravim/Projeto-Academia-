import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MobileApp } from './MobileApp';

/** Excluir o treino em andamento na aba Treinos tira a sessão descartada da aba Sessão e apaga o sinal da barra. */
const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
const banco = vi.hoisted(() => ({
  ativa: null as { id: string; treinoId: string } | null, excluidos: [] as unknown[][],
}));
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
    backup: { chat: { aoAbrirNotificacao: () => {} }, session: {}, sessaoNormalDaFicha: {} },
    exerciseCatalog: {}, peso: {}, dashboard: {},
    treinos: {
      plano: {}, detail: {},
      list: {
        countExerciciosByTreino: 'outra dependência',
        deleteTreino: { execute: async (...args: unknown[]) => {
          banco.excluidos.push(args);
          if (banco.ativa?.treinoId === args[0]) banco.ativa = null;
        } },
      },
    },
    sessao: {
      feature: {
        getSessaoAtiva: { execute: async () => banco.ativa && { ...banco.ativa }, continuaAberta: async (id: string) => banco.ativa?.id === id },
        sugerirTreino: { execute: async () => null }, listTreinos: { execute: async () => [] }, listTreinoExercicios: { execute: async () => [] },
        onTreinosSincronizados: () => () => {}, logger: { error: () => {} },
      },
      ativa: {}, decisao: {},
    },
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
vi.mock('../ui/dashboard/DashboardFeature', () => ({ DashboardFeature: () => null }));
vi.mock('../ui/perfil/hooks/usePerfilController', () => ({ PERFIL_NOME_KEY: 'n', PERFIL_FOTO_KEY: 'f' }));
vi.mock('../ui/sessao/hooks/useSessaoAtivaController', () => ({ useSessaoAtivaController: () => ({ detalhe: null }) }));
vi.mock('../ui/sessao/hooks/useSessaoDecisaoController', () => ({ useSessaoDecisaoController: () => ({}) }));
vi.mock('../ui/sessao/components/SessaoProgressaoContext', () => ({
  SessaoProgressaoProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../ui/sessao/screens/SessaoAtivaScreen', () => ({ SessaoAtivaScreen: host('SessaoAtiva') }));
vi.mock('../ui/sessao/screens/SessaoDecisaoScreen', () => ({ SessaoDecisaoScreen: () => null }));
vi.mock('../ui/sessao/screens/SessaoInicioScreen', () => ({ SessaoInicioScreen: host('SessaoInicio') }));
vi.mock('../ui/sessao/screens/SessaoResumoScreen', () => ({ SessaoResumoScreen: () => null }));
vi.mock('../ui/shared/LoadingScreen', () => ({ LoadingScreen: () => null }));
vi.mock('../ui/shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(colors), useTheme: () => colors, useThemeProvider: () => colors };
});
vi.mock('../ui/shared/i18n', () => ({
  LocaleProvider: ({ children }: { children: ReactNode }) => children, useT: () => (key: string) => key,
  useLocale: () => 'pt-BR', translate: (_l: string, key: string) => key,
}));

let r: ReactTestRenderer;
const nos = (tipo: string) => r.root.findAll((n) => (n.type as unknown) === tipo);
const sinal = () => r.root.findAll((n) => (n.type as unknown) === 'View' && n.props.testID === 'aba-em-andamento').length;
const abrirTreinosCom = async (treinoId: string) => {
  banco.ativa = { id: 'sessao-1', treinoId };
  banco.excluidos = [];
  await act(async () => { r = TestRenderer.create(createElement(MobileApp)); });
  const aba = r.root.find((n) => (n.type as unknown) === 'Pressable' && String(n.props.accessibilityLabel).startsWith('tabs.treinos'));
  await act(async () => { aba.props.onPress(); });
};
const excluir = async (...args: unknown[]) => {
  await act(async () => { await nos('TreinoFeature')[0].props.dependencies.list.deleteTreino.execute(...args); });
};

describe('MobileApp: excluir um treino e a aba Sessão', () => {
  afterEach(async () => { await act(async () => { r.unmount(); }); });

  it('a sessão descartada com o treino sai da aba e o sinal apaga, sem precisar voltar à aba', async () => {
    await abrirTreinosCom('t1');
    expect([nos('SessaoAtiva').length, sinal()]).toEqual([1, 1]);

    await excluir('t1', { apagarHistorico: true });

    expect(banco.excluidos).toEqual([['t1', { apagarHistorico: true }]]);
    expect([nos('SessaoAtiva').length, nos('SessaoInicio').length, sinal()]).toEqual([0, 1, 0]);
  });

  it('excluir outro treino não mexe na sessão em andamento, e as demais dependências da lista continuam lá', async () => {
    await abrirTreinosCom('t1');
    await excluir('t2');
    expect([nos('SessaoAtiva').length, sinal()]).toEqual([1, 1]);
    expect(nos('TreinoFeature')[0].props.dependencies.list.countExerciciosByTreino).toBe('outra dependência');
  });
});
