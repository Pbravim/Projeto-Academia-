import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { buildPesoViewModel } from '../../peso/presenters/buildPesoViewModel';
import { criarPilhaDeVoltar, type PilhaDeVoltar, VoltarContext } from '../../shared/voltar';

import { PerfilScreen } from './PerfilScreen';

/** Voltar do Android fecha Configurações/Peso antes de sair do Perfil; e a balança usa a cor do tema. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  ActivityIndicator: host('ActivityIndicator'), Image: host('Image'), KeyboardAvoidingView: host('KeyboardAvoidingView'),
  TextInput: host('TextInput'), Platform: { OS: 'android' }, useColorScheme: () => 'dark',
  useWindowDimensions: () => ({ width: 375, height: 812 }), StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('@react-native-community/datetimepicker', () => ({ default: host('DateTimePicker') }));
vi.mock('react-native-svg', () => ({
  default: host('Svg'), Circle: host('Circle'), Defs: host('Defs'), LinearGradient: host('LinearGradient'), Path: host('Path'), Stop: host('Stop'),
}));
vi.mock('../../shared/theme', () => ({
  useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }),
  useThemePreference: () => ({ preference: 'dark', setPreference: vi.fn() }),
}));
vi.mock('../../shared/i18n', () => ({
  useT: () => (key: string) => key, useLocale: () => 'pt-BR',
  useLocalePreference: () => ({ preference: 'system', setPreference: vi.fn() }),
}));
vi.mock('@expo/vector-icons', () => ({ Ionicons: host('Ionicons') }));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: () => null }));
vi.mock('../../shared/components/LanguagePickerModal', () => ({ LanguagePickerModal: () => null }));

const props = () => ({
  perfil: { displayName: 'Ana', photoUri: null, onSaveName: vi.fn(), onPickPhoto: vi.fn() },
  peso: {
    viewModel: buildPesoViewModel([]), pesoKgInput: '', observacaoInput: '', selectedDate: new Date('2026-09-12T10:00:00.000Z'),
    errorMessage: null, feedbackMessage: null, isLoading: false, isSubmitting: false, deletingId: null,
    onChangePesoKg: vi.fn(), onChangeObservacao: vi.fn(), onChangeDate: vi.fn(), onSubmit: vi.fn(), onDelete: vi.fn(),
  },
  statsState: { stats: null, isLoading: false },
  isExporting: false, isResetting: false, isBackingUp: false, isImporting: false,
  onExportar: vi.fn(), onReset: vi.fn(), onBackup: vi.fn(), onImport: vi.fn(),
}) as unknown as Parameters<typeof PerfilScreen>[0];

let pilha: PilhaDeVoltar;
let r: ReactTestRenderer;
const textos = () => r.root.findAll((n) => n.type === ('Text' as never)).map((n) => n.props.children);
const voltar = async () => {
  let fechou = false;
  await act(async () => { fechou = pilha.fecharTopo(); });
  return fechou;
};
const icone = () => r.root.find((n) => n.type === ('Ionicons' as never) && n.props.name === 'scale-outline' && n.props.size === 22);
const linhaDoPeso = () => {
  let no = icone().parent;
  while (no && no.type !== ('Pressable' as never)) no = no.parent;
  return no!;
};

beforeEach(async () => {
  pilha = criarPilhaDeVoltar();
  await act(async () => {
    r = TestRenderer.create(createElement(VoltarContext.Provider, { value: pilha }, createElement(PerfilScreen, props())));
  });
});

describe('PerfilScreen — voltar do Android', () => {
  it('fecha Configurações e só então libera o voltar', async () => {
    expect(await voltar()).toBe(false);
    const engrenagem = r.root.find((n) => n.type === ('Pressable' as never) && n.props.accessibilityLabel === 'perfil.config.title');
    await act(async () => { engrenagem.props.onPress(); });
    expect(textos()).toContain('perfil.config.tema');

    expect(await voltar()).toBe(true);
    expect(textos()).not.toContain('perfil.config.tema');
    expect(await voltar()).toBe(false);
  });

  it('a seção de peso expandida não consome o voltar: ela pode estar fora da vista', async () => {
    await act(async () => { linhaDoPeso().props.onPress(); });
    expect(textos()).toContain('peso.form.pesoKgLabel');

    expect(await voltar()).toBe(false);
  });
});

it('as opções de tema têm alvo de toque de pelo menos 44 de altura', async () => {
  const engrenagem = r.root.find((n) => n.type === ('Pressable' as never) && n.props.accessibilityLabel === 'perfil.config.title');
  await act(async () => { engrenagem.props.onPress(); });
  for (const opcao of r.root.findAll((n) => n.type === ('Pressable' as never) && n.props.accessibilityRole === 'radio')) {
    expect(Object.assign({}, ...opcao.props.style({ pressed: false }).filter(Boolean)).minHeight).toBeGreaterThanOrEqual(44);
  }
});

describe('PerfilScreen — balança do cartão Peso', () => {
  it('usa a cor de texto do tema (sem cor, saía preta sobre o cartão escuro)', () => {
    expect(icone().props.color).toBe('textPrimary');
  });

  it('os ícones do seletor de tema também usam cor do tema (o sol saía preto no escuro)', async () => {
    const engrenagem = r.root.find((n) => n.type === ('Pressable' as never) && n.props.accessibilityLabel === 'perfil.config.title');
    await act(async () => { engrenagem.props.onPress(); });
    const opcoes = r.root.findAll((n) => n.type === ('Pressable' as never) && n.props.accessibilityRole === 'radio');
    const cores = opcoes.map((o) => Object.assign({}, ...o.findAll((n) => n.type === ('Text' as never))[0].props.style).color);
    expect(cores.sort()).toEqual(['accentText', 'textSecondary']);
  });
});
