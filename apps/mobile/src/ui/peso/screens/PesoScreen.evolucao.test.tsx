import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { PesoEvolucaoViewModel } from '../presenters/buildPesoEvolucaoViewModel';

import { PesoScreen } from './PesoScreen';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  TextInput: host('TextInput'), ActivityIndicator: host('ActivityIndicator'),
  StyleSheet: { create: (s: unknown) => s }, Platform: { OS: 'android' },
}));
vi.mock('@react-native-community/datetimepicker', () => ({ default: host('DateTimePicker') }));
vi.mock('../../shared/LineChart', () => ({ LineChart: host('LineChart') }));
vi.mock('../../shared/i18n', () => ({ useT: () => (key: string) => key, useLocale: () => 'pt-BR' }));
vi.mock('../../shared/i18n/formatters', () => ({ formatFullDate: () => '01/01/2026', formatTime: () => '10:00' }));
vi.mock('../../shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(colors), useTheme: () => colors };
});

type Props = Parameters<typeof PesoScreen>[0];

async function render(props: Props): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = TestRenderer.create(createElement(PesoScreen, props)); });
  return renderer;
}

const evolucao: PesoEvolucaoViewModel = {
  periodos: [
    { valor: 7, label: '7 dias', selecionado: false }, { valor: 30, label: '30 dias', selecionado: true },
  ],
  chartPoints: [{ pesoKg: 80, label: '01/05' }, { pesoKg: 81, label: '02/05' }, { pesoKg: 82, label: '03/05' }],
  mediaMovel: [null, 80.5, 81],
  mediaMovelAtual: '81,0 kg',
  mediaSemanal: { valor: '81,0 kg', variacao: '-0,5 kg vs. anterior' },
  mediaMensal: { valor: null, variacao: null },
  variacao: { kg: '+2,0 kg', percentual: '+2,5%', aumentou: true },
  semDadosNoPeriodo: false,
};

const card = { id: 'a', peso: '80 kg', data: '01/05/2026', observacao: null, delta: null, pesoAumentou: false };

function montarProps(extra: Partial<Props> = {}): Props {
  return {
    viewModel: { cards: [card], emptyStateMessage: null, pesoAtual: '80 kg', chartPoints: [] },
    pesoKgInput: '', observacaoInput: '', selectedDate: new Date('2026-01-01T10:00:00'),
    errorMessage: null, feedbackMessage: null, isLoading: false, isSubmitting: false, deletingId: null,
    onChangePesoKg: vi.fn(), onChangeObservacao: vi.fn(), onChangeDate: vi.fn(),
    onSubmit: vi.fn(async () => {}), onDelete: vi.fn(async () => {}),
    evolucao, onChangePeriodo: vi.fn(), editingId: null, onStartEdit: vi.fn(), onCancelEdit: vi.fn(),
    ...extra,
  };
}

const todosPorTestId = (renderer: ReactTestRenderer, testID: string) =>
  renderer.root.findAll((n) => n.props.testID === testID && typeof n.type === 'string');
const porTestId = (renderer: ReactTestRenderer, testID: string) => todosPorTestId(renderer, testID)[0];

const textos = (renderer: ReactTestRenderer) =>
  renderer.root.findAllByType('Text').map((n) => n.props.children).flat().filter((v) => typeof v === 'string');

describe('PesoScreen — evolução e edição', () => {
  it('desenha o gráfico com os pontos do período e a média móvel alinhada', async () => {
    const renderer = await render(montarProps());
    const chart = renderer.root.findByType('LineChart');
    expect(chart.props.points).toEqual([
      { value: 80, label: '01/05' }, { value: 81, label: '02/05' }, { value: 82, label: '03/05' },
    ]);
    expect(chart.props.secondaryValues).toEqual([null, 80.5, 81]);
    expect(textos(renderer)).toEqual(expect.arrayContaining([
      '81,0 kg', '+2,0 kg', '+2,5%', '-0,5 kg vs. anterior', 'peso.legendaMediaMovel',
    ]));
  });

  it('média sem dado mostra "sem dados", nunca zero', async () => {
    const renderer = await render(montarProps());
    expect(textos(renderer)).toContain('peso.semMedia');
    expect(textos(renderer)).not.toContain('0 kg');
  });

  it('tocar num período avisa o controller e marca o selecionado', async () => {
    const onChangePeriodo = vi.fn();
    const renderer = await render(montarProps({ onChangePeriodo }));
    await act(async () => { porTestId(renderer, 'peso-periodo-7').props.onPress(); });
    expect(onChangePeriodo).toHaveBeenCalledWith(7);
    expect(porTestId(renderer, 'peso-periodo-30').props.accessibilityState).toEqual({ selected: true });
  });

  it('período sem pesagem troca o gráfico pelo aviso', async () => {
    const renderer = await render(montarProps({
      evolucao: { ...evolucao, chartPoints: [], mediaMovel: [], variacao: null, semDadosNoPeriodo: true },
    }));
    expect(renderer.root.findAllByType('LineChart')).toHaveLength(0);
    expect(textos(renderer)).toContain('peso.semDadosPeriodo');
  });

  it('sem registro nenhum, o cartão de evolução não aparece', async () => {
    const renderer = await render(montarProps({
      viewModel: { cards: [], emptyStateMessage: 'Sem registros', pesoAtual: null, chartPoints: [] },
    }));
    expect(todosPorTestId(renderer, 'peso-periodo-30')).toHaveLength(0);
  });

  it('editar um registro chama o controller com o id', async () => {
    const onStartEdit = vi.fn();
    const renderer = await render(montarProps({ onStartEdit }));
    await act(async () => { porTestId(renderer, 'peso-editar-a').props.onPress(); });
    expect(onStartEdit).toHaveBeenCalledWith('a');
  });

  it('em edição: título e botão mudam e cancelar chama o controller', async () => {
    const onCancelEdit = vi.fn();
    const renderer = await render(montarProps({ editingId: 'a', onCancelEdit }));
    expect(textos(renderer)).toEqual(expect.arrayContaining(['peso.editarTitulo', 'peso.salvarEdicao']));
    expect(textos(renderer)).not.toContain('peso.form.registrar');
    await act(async () => { porTestId(renderer, 'peso-cancelar-edicao').props.onPress(); });
    expect(onCancelEdit).toHaveBeenCalled();
  });

  it('sem a ação de editar (controller antigo), não há botão de editar nem de cancelar', async () => {
    const renderer = await render(montarProps({ onStartEdit: undefined }));
    expect(todosPorTestId(renderer, 'peso-editar-a')).toHaveLength(0);
    expect(todosPorTestId(renderer, 'peso-cancelar-edicao')).toHaveLength(0);
  });
});
