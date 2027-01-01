import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { enUS } from '../../shared/i18n/translations/en-US';
import { ptBR } from '../../shared/i18n/translations/pt-BR';

import { ExercicioDetalheScreen } from './ExercicioDetalheScreen';

/** #165: nome em linha própria, rótulos distintos e "Finalizar sessão" afastado de "Concluir exercício". */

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
vi.mock('../components/PickerCarousel', () => ({ PickerCarousel: host('PickerCarousel') }));
vi.mock('../components/RestTimerBanner', () => ({ RestTimerBanner: host('RestTimerBanner') }));
vi.mock('../../exercises/components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: host('ExerciseMediaViewer') }));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: host('ConfirmDialog') }));
vi.mock('../../shared/hooks/useAndroidBack', () => ({ useAndroidBack: vi.fn() }));
vi.mock('../../shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(colors), useTheme: () => colors };
});
vi.mock('../../shared/i18n', () => ({ useT: () => (key: string) => key, useLocale: () => 'pt-BR' }));

const NOME = 'Cross Over Polia Alta Unilateral';

async function render(): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  const fn = () => vi.fn().mockResolvedValue(undefined);
  await act(async () => {
    renderer = TestRenderer.create(createElement(ExercicioDetalheScreen, {
      sessaoExercicio: {
        id: 'se1', exercicioId: 'ex1', nomeSnapshot: NOME, grupoMuscularSnapshot: 'peito',
        equipamentoSnapshot: null, nomeOriginalSnapshot: null, realizado: false,
        seriesRecomendadas: 3, execucoesRecomendadas: 8, cargaPadrao: 40, tempoDescansoSegundos: 60,
        metodo: 'normal', trackingTypeSnapshot: 'reps_load',
        duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null, intensidadeRecomendada: null,
      } as never,
      series: [], sugestao: null, isLastExercicio: true, mediaOnline: null, mediaLocal: null,
      onRegistrarSerie: fn(), onRegistrarSeriesEmLote: fn(), onDeleteSerie: fn(), onUpdateSerie: fn(),
      onToggleRealizado: fn(), onAbrirSubstituicao: fn(), onAtualizarMetodo: fn(),
      onRegistrarSegmento: vi.fn().mockResolvedValue(true), onRemoverSegmento: fn(),
      onProximoExercicio: vi.fn(), onFinalizarSessao: vi.fn(), onBack: vi.fn(),
    }));
  });
  return renderer;
}

const temTexto = (node: ReactTestInstance, texto: string) =>
  node.findAll((n) => n.type === ('Text' as never) && n.props.children === texto).length > 0;

describe('ExercicioDetalheScreen — cabeçalho e finalização (#165)', () => {
  it('mostra o nome em até duas linhas, com "Trocar exercício" na mesma linha e sem botão de marcar feito', async () => {
    const renderer = await render();
    const nome = renderer.root.find((n) => n.type === ('Text' as never) && n.props.children === NOME);
    expect(nome.props.numberOfLines).toBe(2);
    let linha = nome.parent!;
    while (linha.type !== ('View' as never) || linha.props.testID !== 'cabecalho-titulo') linha = linha.parent!;
    expect(temTexto(linha, 'sessao.common.trocarExercicio')).toBe(true);
    expect(temTexto(linha, 'sessao.common.finalizar')).toBe(false);
  });

  it('separa "Finalizar sessão" de "Concluir exercício" com um divisor', async () => {
    const renderer = await render();
    const marcos = renderer.root
      .findAll((n) => (n.type === ('Text' as never)
        && ['sessao.common.concluirExercicioBtn', 'sessao.common.finalizarSessao'].includes(n.props.children))
        || (n.type === ('View' as never) && n.props.testID === 'separador-navegacao'))
      .map((n) => n.props.testID ?? n.props.children);
    expect(marcos).toEqual(['sessao.common.concluirExercicioBtn', 'separador-navegacao', 'sessao.common.finalizarSessao']);
  });

  it('o botão do topo tem rótulo diferente dos de concluir e finalizar sessão', () => {
    expect(ptBR.sessao.common.finalizar).toBe('Marcar feito');
    expect(enUS.sessao?.common?.finalizar).toBe('Mark done');
  });
});
