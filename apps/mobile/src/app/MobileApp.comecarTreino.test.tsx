import { createElement, type ReactNode, useContext } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PerguntaPendenteContext } from '../ui/sessao/perguntaPendente';

import { MobileApp } from './MobileApp';

/** Aba Sessão com o controlador de verdade: a sessão que ela mostra é a que está aberta no banco. */
interface Sessao { id: string; treinoId: string }
const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
const banco = vi.hoisted(() => ({ ativa: null as { id: string; treinoId: string } | null, outraAberta: '', falhar: false, montagens: [] as string[] }));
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
    backup: { chat: { aoAbrirNotificacao: () => {} }, session: {}, prescricoesRecebidas: {}, sessaoNormalDaFicha: {} },
    exerciseCatalog: {}, peso: {}, dashboard: {},
    treinos: { list: {}, plano: {}, detail: { cancelarSessao: async () => { banco.ativa = null; } } },
    sessao: {
      feature: {
        getSessaoAtiva: { execute: async () => {
          if (banco.falhar) throw new Error('banco ocupado');
          return banco.ativa && { ...banco.ativa };
        }, continuaAberta: async (id: string) => {
          if (banco.falhar) throw new Error('banco ocupado');
          return banco.ativa?.id === id || banco.outraAberta === id;
        } },
        iniciarSessao: { execute: async (treinoId: string) => { banco.ativa = { id: `sessao-${treinoId}`, treinoId }; return banco.ativa; } },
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
vi.mock('../ui/prescricoes/PrescricoesRecebidas', () => ({ PrescricoesRecebidas: host('PrescricoesRecebidas') }));
vi.mock('../ui/treinos/TreinoFeature', () => ({
  TreinoFeature: (props: { fichasRecebidas?: ReactNode }) => createElement('TreinoFeature',
    { ...props, temPergunta: useContext(PerguntaPendenteContext) } as object, props.fichasRecebidas),
}));
vi.mock('../ui/dashboard/DashboardFeature', () => ({ DashboardFeature: () => null }));
vi.mock('../ui/perfil/hooks/usePerfilController', () => ({ PERFIL_NOME_KEY: 'n', PERFIL_FOTO_KEY: 'f' }));
vi.mock('../ui/sessao/hooks/useSessaoAtivaController', async () => {
  const { useState } = await import('react');
  return {
    useSessaoAtivaController: (sessao: Sessao, _d: unknown, onFinalizado: unknown) => {
      useState(() => banco.montagens.push(sessao.id));
      return { detalhe: null, sessaoId: sessao.id, onFinalizado };
    },
  };
});
vi.mock('../ui/sessao/hooks/useSessaoDecisaoController', () => ({
  useSessaoDecisaoController: (_s: unknown, _d: unknown, _deps: unknown, onConcluido: () => void) => ({ onConcluido }),
}));
vi.mock('../ui/sessao/components/SessaoProgressaoContext', () => ({
  SessaoProgressaoProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../ui/sessao/screens/SessaoAtivaScreen', () => ({ SessaoAtivaScreen: host('SessaoAtiva') }));
vi.mock('../ui/sessao/screens/SessaoDecisaoScreen', () => ({ SessaoDecisaoScreen: host('SessaoDecisao') }));
vi.mock('../ui/sessao/screens/SessaoInicioScreen', () => ({ SessaoInicioScreen: host('SessaoInicio') }));
vi.mock('../ui/sessao/screens/SessaoResumoScreen', () => ({ SessaoResumoScreen: host('SessaoResumo') }));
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
const irPara = async (nome: string) => {
  await act(async () => {
    r.root.find((n) => (n.type as unknown) === 'Pressable' && String(n.props.accessibilityLabel).startsWith(nome)).props.onPress();
  });
};
const sinal = () => r.root.findAll((n) => (n.type as unknown) === 'View' && n.props.testID === 'aba-em-andamento').length;
const comecar = async (treinoId: string) => { await act(async () => { await nos('TreinoFeature')[0].props.onComecarTreino(treinoId); }); };
const montarCom = async (ativa: Sessao | null) => {
  banco.ativa = ativa;
  await act(async () => { r = TestRenderer.create(createElement(MobileApp)); });
};
const finalizar = async (tipo = 'nenhuma') => {
  const { sessaoId, onFinalizado } = nos('SessaoAtiva')[0].props;
  banco.ativa = null;
  await act(async () => { onFinalizado({ sessao: { id: sessaoId } }, { tipo }); });
};

describe('MobileApp: a aba Sessão acompanha a sessão que começa ou termina em outra aba', () => {
  beforeEach(() => { banco.falhar = false; banco.outraAberta = ''; banco.montagens = []; });
  afterEach(async () => { await act(async () => { r.unmount(); }); });

  it('cancelada no detalhe do treino, a sessão antiga sai da aba; a nova é a que aparece', async () => {
    await montarCom({ id: 'sessao-t1', treinoId: 't1' });
    await irPara('tabs.treinos');
    expect(sinal()).toBe(1);

    await act(async () => { await nos('TreinoFeature')[0].props.dependencies.detail.cancelarSessao('sessao-t1'); });
    expect(sinal()).toBe(0);
    expect(nos('SessaoAtiva')).toHaveLength(0);

    await comecar('t2');
    expect(nos('SessaoAtiva')[0].props.sessaoId).toBe('sessao-t2');
  });

  it('troca a sessão mesmo sem ninguém avisar que a anterior foi cancelada, com a tela zerada', async () => {
    await montarCom({ id: 'sessao-t1', treinoId: 't1' });
    await irPara('tabs.treinos');
    banco.ativa = null;
    await comecar('t2');
    expect(nos('SessaoAtiva')[0].props.sessaoId).toBe('sessao-t2');
    expect(banco.montagens).toEqual(['sessao-t1', 'sessao-t2']);
  });

  it('com o resumo do treino anterior aberto, começar outro mostra o novo e acende o sinal', async () => {
    await montarCom({ id: 'sessao-t1', treinoId: 't1' });
    await finalizar();
    expect(nos('SessaoResumo')).toHaveLength(1);

    await irPara('tabs.treinos');
    await comecar('t2');
    expect(nos('SessaoResumo')).toHaveLength(0);
    expect(nos('SessaoAtiva')[0].props.sessaoId).toBe('sessao-t2');
    await irPara('tabs.treinos');
    expect(sinal()).toBe(1);
  });

  it('a ficha do personal começada na aba Treinos também substitui o resumo', async () => {
    await montarCom({ id: 'sessao-t1', treinoId: 't1' });
    await finalizar();
    await irPara('tabs.treinos');
    banco.ativa = { id: 'sessao-ficha', treinoId: 'ficha' };
    await act(async () => { nos('PrescricoesRecebidas')[0].props.sessaoNormal.abrir(); });
    expect(nos('SessaoAtiva')[0].props.sessaoId).toBe('sessao-ficha');
  });

  it('voltar à aba com a sessão já encerrada leva ao início', async () => {
    await montarCom({ id: 'sessao-t1', treinoId: 't1' });
    await irPara('tabs.evolucao');
    banco.ativa = null;
    await irPara('tabs.sessao');
    expect(nos('SessaoAtiva')).toHaveLength(0);
    expect(nos('SessaoInicio')).toHaveLength(1);
  });

  it('voltar à aba com a mesma sessão, ou sem conseguir conferir, não mexe na tela', async () => {
    await montarCom({ id: 'sessao-t1', treinoId: 't1' });
    await irPara('tabs.evolucao');
    await irPara('tabs.sessao');
    banco.falhar = true;
    await irPara('tabs.evolucao');
    await irPara('tabs.sessao');
    expect(nos('SessaoAtiva')[0].props.sessaoId).toBe('sessao-t1');
    expect(banco.montagens).toEqual(['sessao-t1']);
  });

  it('se a sincronização trouxer outra sessão mais nova, a que está na tela continua enquanto estiver aberta', async () => {
    await montarCom({ id: 'sessao-t1', treinoId: 't1' });
    await irPara('tabs.evolucao');
    banco.ativa = { id: 'sessao-outro-aparelho', treinoId: 't9' };
    banco.outraAberta = 'sessao-t1';
    await irPara('tabs.sessao');
    expect(banco.montagens).toEqual(['sessao-t1']);

    // Encerrada a que estava na tela, aparece a outra.
    await irPara('tabs.evolucao');
    banco.outraAberta = '';
    await irPara('tabs.sessao');
    expect(nos('SessaoAtiva')[0].props.sessaoId).toBe('sessao-outro-aparelho');
  });

  it('a pergunta sem resposta é avisada às outras abas, e ir responder não a apaga', async () => {
    await montarCom({ id: 'sessao-t1', treinoId: 't1' });
    await irPara('tabs.treinos');
    const temPergunta = () => (nos('TreinoFeature')[0].props.temPergunta as () => boolean)();
    expect(temPergunta()).toBe(false);
    await irPara('tabs.sessao');
    await finalizar('salvar_como_treino');
    await irPara('tabs.treinos');
    expect(temPergunta()).toBe(true);

    await act(async () => { nos('PrescricoesRecebidas')[0].props.sessaoNormal.abrir(); });
    expect(nos('SessaoDecisao')).toHaveLength(1);
    await act(async () => { nos('SessaoDecisao')[0].props.onConcluido(); });
    expect(nos('SessaoResumo')).toHaveLength(1);
    expect(temPergunta()).toBe(false);
  });

  it('a resposta que termina de gravar depois de outro treino começar não esconde o treino novo', async () => {
    await montarCom({ id: 'sessao-t1', treinoId: 't1' });
    await finalizar('salvar_como_treino');
    const { onConcluido } = nos('SessaoDecisao')[0].props as { onConcluido: () => void };
    await irPara('tabs.treinos');
    await comecar('t2');
    await act(async () => { onConcluido(); });
    expect(nos('SessaoAtiva')[0].props.sessaoId).toBe('sessao-t2');
  });

  it('voltar à aba com o resumo aberto mantém o resumo', async () => {
    await montarCom({ id: 'sessao-t1', treinoId: 't1' });
    await finalizar();
    await irPara('tabs.evolucao');
    await irPara('tabs.sessao');
    expect(nos('SessaoResumo')).toHaveLength(1);
  });
});
