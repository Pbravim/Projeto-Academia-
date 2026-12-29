import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { RegistroPesoPrimitives } from '../../../domain/peso/entities/RegistroPeso';
import { buildPesoEvolucaoViewModel } from '../../peso/presenters/buildPesoEvolucaoViewModel';
import { buildPesoViewModel } from '../../peso/presenters/buildPesoViewModel';

import { PerfilScreen } from './PerfilScreen';

/** Peso no Perfil (#157): cartão de evolução com período e média móvel, e edição de registro. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);

vi.mock('react-native', () => ({
  View: host('View'),
  Text: host('Text'),
  Pressable: host('Pressable'),
  ScrollView: host('ScrollView'),
  ActivityIndicator: host('ActivityIndicator'),
  Image: host('Image'),
  KeyboardAvoidingView: host('KeyboardAvoidingView'),
  TextInput: host('TextInput'),
  Platform: { OS: 'ios' },
  useColorScheme: () => 'light',
  useWindowDimensions: () => ({ width: 375, height: 812 }),
  StyleSheet: { create: (s: unknown) => s },
}));

vi.mock('@react-native-community/datetimepicker', () => ({
  default: host('DateTimePicker'),
}));

vi.mock('react-native-svg', () => ({
  default: host('Svg'),
  Circle: host('Circle'),
  Defs: host('Defs'),
  LinearGradient: host('LinearGradient'),
  Path: host('Path'),
  Stop: host('Stop'),
}));

vi.mock('../../shared/theme', () => ({
  useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }),
  useThemePreference: () => ({ preference: 'light', setPreference: vi.fn() }),
}));

vi.mock('../../shared/i18n', () => ({
  useT: () => (key: string) => key,
  useLocale: () => 'pt-BR',
  useLocalePreference: () => ({ preference: 'system', setPreference: vi.fn() }),
}));

vi.mock('@expo/vector-icons', () => ({ Ionicons: host('Ionicons') }));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: host('ConfirmDialog') }));
vi.mock('../../shared/components/LanguagePickerModal', () => ({ LanguagePickerModal: host('LanguagePickerModal') }));

function baseProps(): Parameters<typeof PerfilScreen>[0] {
  return {
    perfil: {
      displayName: 'Ana',
      photoUri: null,
      onSaveName: vi.fn(async () => {}),
      onPickPhoto: vi.fn(),
    },
    peso: {
      viewModel: buildPesoViewModel([]),
      pesoKgInput: '',
      observacaoInput: '',
      selectedDate: new Date('2026-09-12T10:00:00.000Z'),
      errorMessage: null,
      feedbackMessage: null,
      isLoading: false,
      isSubmitting: false,
      deletingId: null,
      onChangePesoKg: vi.fn(),
      onChangeObservacao: vi.fn(),
      onChangeDate: vi.fn(),
      onSubmit: vi.fn(async () => {}),
      onDelete: vi.fn(async () => {}),
    },
    statsState: { stats: null, isLoading: false },
    isExporting: false,
    isResetting: false,
    isBackingUp: false,
    isImporting: false,
    onExportar: vi.fn(async () => {}),
    onReset: vi.fn(async () => {}),
    onBackup: vi.fn(async () => {}),
    onImport: vi.fn(),
  };
}

async function render(props: Parameters<typeof PerfilScreen>[0]): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(createElement(PerfilScreen, props));
  });
  return renderer;
}

/** Finds the nearest ancestor `Pressable` of a `Text` node whose children equal `text`. */
function findPressableByText(renderer: ReactTestRenderer, text: string) {
  const textNode = renderer.root.findAll((n) => n.type === 'Text' && n.props.children === text)[0];
  let node = textNode?.parent ?? null;
  while (node && node.type !== 'Pressable') node = node.parent;
  return node;
}

const hoje = new Date(2026, 8, 12, 10);
const registros: RegistroPesoPrimitives[] = [
  { id: 'r3', pesoKg: 79, dataRegistro: new Date(2026, 8, 11, 8).toISOString(), observacao: null },
  { id: 'r2', pesoKg: 80, dataRegistro: new Date(2026, 8, 9, 8).toISOString(), observacao: 'em jejum' },
  { id: 'r1', pesoKg: 81, dataRegistro: new Date(2026, 8, 7, 8).toISOString(), observacao: null },
];

function propsComPeso(extra: Partial<Parameters<typeof PerfilScreen>[0]['peso']> = {}) {
  const props = baseProps();
  props.peso = {
    ...props.peso,
    viewModel: buildPesoViewModel(registros),
    evolucao: buildPesoEvolucaoViewModel(registros, 30, hoje, 'pt-BR'),
    onChangePeriodo: vi.fn(),
    editingId: null,
    onStartEdit: vi.fn(),
    onCancelEdit: vi.fn(),
    ...extra,
  };
  return props;
}

const porTestId = (renderer: ReactTestRenderer, testID: string) =>
  renderer.root.findAll((n) => n.props.testID === testID && typeof n.type === 'string');

async function abrirPeso(renderer: ReactTestRenderer) {
  const medicaoRow = findPressableByText(renderer, 'perfil.medidas.peso');
  await act(async () => { medicaoRow?.props.onPress(); });
}

describe('PerfilScreen — peso corporal (#157)', () => {
  it('mostra o cartão de evolução com os períodos e a linha da média móvel', async () => {
    const renderer = await render(propsComPeso());
    expect(porTestId(renderer, 'peso-periodo-30')[0].props.accessibilityState).toEqual({ selected: true });
    expect(porTestId(renderer, 'line-chart-secondary')).toHaveLength(0); // só um dia tem média móvel: sem linha
    const texts = renderer.root.findAllByType('Text').map((n) => n.props.children);
    expect(texts).toContain('80,0 kg'); // média de 7 dias de hoje: (81 + 80 + 79) / 3
    expect(texts).toContain('-2,0 kg'); // variação do período: 81 → 79
  });

  it('desenha a linha tracejada quando há média móvel em dois dias ou mais', async () => {
    const maisUm = [{ id: 'r4', pesoKg: 78, dataRegistro: new Date(2026, 8, 12, 8).toISOString(), observacao: null }, ...registros];
    const renderer = await render(propsComPeso({
      viewModel: buildPesoViewModel(maisUm), evolucao: buildPesoEvolucaoViewModel(maisUm, 30, hoje, 'pt-BR'),
    }));
    expect(porTestId(renderer, 'line-chart-secondary')).toHaveLength(1);
  });

  it('trocar o período avisa o controller', async () => {
    const props = propsComPeso();
    const renderer = await render(props);
    await act(async () => { porTestId(renderer, 'peso-periodo-7')[0].props.onPress(); });
    expect(props.peso.onChangePeriodo).toHaveBeenCalledWith(7);
  });

  it('sem a evolução no estado (controller antigo), mantém o gráfico simples', async () => {
    const props = propsComPeso({ evolucao: undefined });
    const renderer = await render(props);
    expect(porTestId(renderer, 'peso-periodo-30')).toHaveLength(0);
    expect(renderer.root.findAllByType('Svg')).toHaveLength(1);
  });

  it('editar um registro do histórico chama o controller com o id', async () => {
    const props = propsComPeso();
    const renderer = await render(props);
    await abrirPeso(renderer);
    await act(async () => { porTestId(renderer, 'peso-editar-r2')[0].props.onPress(); });
    expect(props.peso.onStartEdit).toHaveBeenCalledWith('r2');
  });

  it('em edição: o botão vira "salvar alterações" e cancelar chama o controller', async () => {
    const props = propsComPeso({ editingId: 'r2' });
    const renderer = await render(props);
    await abrirPeso(renderer);
    expect(findPressableByText(renderer, 'peso.salvarEdicao')).toBeTruthy();
    expect(findPressableByText(renderer, 'peso.form.registrar')).toBeFalsy();
    await act(async () => { porTestId(renderer, 'peso-cancelar-edicao')[0].props.onPress(); });
    expect(props.peso.onCancelEdit).toHaveBeenCalledTimes(1);
  });

  it('fora de edição não há cancelar; sem a ação de editar não há botão de editar', async () => {
    const renderer = await render(propsComPeso({ onStartEdit: undefined }));
    await abrirPeso(renderer);
    expect(porTestId(renderer, 'peso-cancelar-edicao')).toHaveLength(0);
    expect(porTestId(renderer, 'peso-editar-r2')).toHaveLength(0);
    expect(findPressableByText(renderer, 'common.delete')).toBeTruthy();
  });

  it('sinal vindo do cartão da aba Evolução abre a seção de peso sem tocar nela', async () => {
    const props = propsComPeso();
    const renderer = await render(props);
    expect(findPressableByText(renderer, 'peso.form.registrar')).toBeFalsy();
    await act(async () => { renderer.update(createElement(PerfilScreen, { ...props, abrirPesoSinal: 1 })); });
    expect(findPressableByText(renderer, 'peso.form.registrar')).toBeTruthy();
  });

  it('enquanto salva, editar e excluir ficam desabilitados (excluir no meio de uma edição ressuscitaria o registro)', async () => {
    const renderer = await render(propsComPeso({ isSubmitting: true }));
    await abrirPeso(renderer);
    expect(porTestId(renderer, 'peso-editar-r2')[0].props.disabled).toBe(true);
    expect(findPressableByText(renderer, 'common.delete')?.props.disabled).toBe(true);
  });
});
