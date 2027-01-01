import { createElement, type ReactNode, useState } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useFecharComVoltar } from '../ui/shared/voltar';

import { MobileApp } from './MobileApp';

/** Voltar do Android no shell: painel aberto → aba Sessão → sistema, um nível por vez. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
const estado = vi.hoisted(() => ({ voltar: [] as (() => boolean)[] }));

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Image: host('Image'), Pressable: host('Pressable'),
  StyleSheet: { create: (s: unknown) => s },
  BackHandler: {
    addEventListener: (_e: string, ouvinte: () => boolean) => {
      estado.voltar.push(ouvinte);
      return { remove: () => { estado.voltar = estado.voltar.filter((o) => o !== ouvinte); } };
    },
  },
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
vi.mock('../ui/treinos/TreinoFeature', () => ({
  TreinoFeature: () => {
    const [aberto, setAberto] = useState(false);
    useFecharComVoltar(aberto, () => setAberto(false));
    return createElement('TreinoFeature', { aberto, abrir: () => setAberto(true) });
  },
}));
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

let r: ReactTestRenderer;
const tocar = async (rotulo: string) => {
  await act(async () => {
    r.root.find((n) => n.type === 'Pressable' && n.props.accessibilityLabel === rotulo).props.onPress();
  });
};
const abaAtiva = () => r.root
  .findAll((n) => n.type === 'Pressable' && n.props.accessibilityState?.selected === true)
  .map((n) => n.props.accessibilityLabel);
const treinos = () => r.root.find((n) => n.type === ('TreinoFeature' as never));
/** Como o Android: o último a registrar responde primeiro, até alguém consumir. */
const voltar = async () => {
  let consumiu = false;
  await act(async () => { consumiu = [...estado.voltar].reverse().some((ouvinte) => ouvinte()); });
  return consumiu;
};

beforeEach(async () => {
  estado.voltar = [];
  vi.stubGlobal('__DEV__', false);
  await act(async () => { r = TestRenderer.create(createElement(MobileApp)); });
});
afterEach(async () => {
  await act(async () => { r.unmount(); });
  vi.unstubAllGlobals();
});

describe('MobileApp — voltar do Android, um nível por vez', () => {
  it.each(['tabs.treinos', 'tabs.exercicios', 'tabs.evolucao'])('em %s sem nada aberto vai para Sessão e só depois sai', async (aba) => {
    await tocar(aba);

    expect(await voltar()).toBe(true);
    expect(abaAtiva()).toEqual(['tabs.sessao']);
    expect(await voltar()).toBe(false);
  });

  it('com um formulário aberto na aba, fecha o formulário antes de mudar de aba', async () => {
    await tocar('tabs.treinos');
    await act(async () => { treinos().props.abrir(); });

    expect(await voltar()).toBe(true);
    expect(treinos().props.aberto).toBe(false);
    expect(abaAtiva()).toEqual(['tabs.treinos']);

    await voltar();
    expect(abaAtiva()).toEqual(['tabs.sessao']);
  });

  it('formulário aberto em aba escondida não segura o voltar da aba visível', async () => {
    await tocar('tabs.treinos');
    await act(async () => { treinos().props.abrir(); });
    await tocar('tabs.sessao');

    expect(await voltar()).toBe(false);
    expect(treinos().props.aberto).toBe(true);
  });

  it('do Perfil volta à aba de onde veio, depois Sessão, depois sai', async () => {
    await tocar('tabs.evolucao');
    await tocar('shell.profileLabel');

    await voltar();
    expect(abaAtiva()).toEqual(['tabs.evolucao']);
    await voltar();
    expect(abaAtiva()).toEqual(['tabs.sessao']);
    expect(await voltar()).toBe(false);
  });
});
