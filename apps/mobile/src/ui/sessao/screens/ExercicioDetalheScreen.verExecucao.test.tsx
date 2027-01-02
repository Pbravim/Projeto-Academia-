import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { ExercicioDetalheScreen } from './ExercicioDetalheScreen';

/** #315: sem mídia, "Ver execução" não aparece. A regra é a mesma do visualizador. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);

vi.mock('react-native', () => ({
  View: host('View'),
  Text: host('Text'),
  TextInput: host('TextInput'),
  ScrollView: host('ScrollView'),
  KeyboardAvoidingView: host('KeyboardAvoidingView'),
  Pressable: host('Pressable'),
  StyleSheet: { create: (s: unknown) => s },
  Platform: { OS: 'ios' },
}));
vi.mock('expo-file-system', () => ({
  File: class {
    constructor(private readonly uri: string) {}
    get exists() { return this.uri.endsWith('existe.gif'); }
  },
}));
vi.mock('../components/PickerCarousel', () => ({ PickerCarousel: host('PickerCarousel') }));
vi.mock('../components/RestTimerBanner', () => ({ RestTimerBanner: host('RestTimerBanner') }));
vi.mock('../components/UltimaSessaoCard', () => ({ UltimaSessaoCard: host('UltimaSessaoCard') }));
vi.mock('../../exercises/components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: host('ExerciseMediaViewer') }));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: host('ConfirmDialog') }));
vi.mock('../../shared/hooks/useAndroidBack', () => ({ useAndroidBack: vi.fn() }));
vi.mock('../../shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(colors), useTheme: () => colors };
});
vi.mock('../../shared/i18n', () => ({ useT: () => (key: string) => key, useLocale: () => 'pt-BR' }));

async function temBotao(mediaOnline: string | null, mediaLocal: string | null): Promise<boolean> {
  const fn = () => vi.fn().mockResolvedValue(undefined);
  let r!: ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(createElement(ExercicioDetalheScreen, {
      sessaoExercicio: {
        id: 'se1', sessaoTreinoId: 's1', exercicioId: 'ex1', nomeSnapshot: 'Supino', grupoMuscularSnapshot: 'peito',
        equipamentoSnapshot: null, nomeOriginalSnapshot: null, realizado: false, seriesRecomendadas: 3,
        execucoesRecomendadas: 8, cargaPadrao: 40, tempoDescansoSegundos: null, metodo: 'normal', grupoId: null,
        trackingTypeSnapshot: 'reps_load', duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null,
        intensidadeRecomendada: null,
      } as never,
      series: [], sugestao: null, isLastExercicio: false, mediaOnline, mediaLocal,
      onRegistrarSerie: fn(), onRegistrarSeriesEmLote: fn(), onDeleteSerie: fn(), onUpdateSerie: fn(),
      onToggleRealizado: fn(), onAbrirSubstituicao: fn(), onAtualizarMetodo: fn(),
      onRegistrarSegmento: vi.fn().mockResolvedValue(true), onRemoverSegmento: fn(),
      onProximoExercicio: vi.fn(), onFinalizarSessao: vi.fn(), onBack: vi.fn(),
    }));
  });
  return r.root.findAll((n) => (n.type as unknown) === 'Text' && n.props.children === 'sessao.detalhe.verExecucao').length > 0;
}

describe('ExercicioDetalheScreen — "Ver execução" (#315)', () => {
  it.each([
    ['sem mídia nenhuma', null, null, false],
    ['só um arquivo local que sumiu', null, 'file:///docs/sumiu.gif', false],
    ['GIF do catálogo embutido', null, 'supino-reto', true],
    ['só mídia do usuário, em arquivo', null, 'file:///docs/existe.gif', true],
    ['só URL', 'https://exemplo.test/x.gif', null, true],
    ['arquivo sumiu mas há URL', 'https://exemplo.test/x.gif', 'file:///docs/sumiu.gif', true],
  ])('%s', async (_nome, online, local, esperado) => {
    expect(await temBotao(online, local)).toBe(esperado);
  });
});
