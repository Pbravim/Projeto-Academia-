import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { buildPesoViewModel } from '../../peso/presenters/buildPesoViewModel';

import { PerfilScreen } from './PerfilScreen';

/** Configurações deixou de ser um painel no meio do Perfil: é uma tela própria, em lista, com o destrutivo por último. */

const host = vi.hoisted(() => (name: string) => (props: Record<string, unknown>) =>
  createElement(name, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  ActivityIndicator: host('ActivityIndicator'), Image: host('Image'), KeyboardAvoidingView: host('KeyboardAvoidingView'),
  TextInput: host('TextInput'), Platform: { OS: 'android' }, useColorScheme: () => 'dark',
  useWindowDimensions: () => ({ width: 375, height: 812 }), StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('@react-native-community/datetimepicker', () => ({ default: () => null }));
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
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: host('ConfirmDialog') }));
vi.mock('../../shared/components/LanguagePickerModal', () => ({ LanguagePickerModal: () => null }));

const onReset = vi.fn();
const props = (over: Record<string, unknown> = {}) => ({
  perfil: { displayName: 'Ana', photoUri: null, onSaveName: vi.fn(), onPickPhoto: vi.fn() },
  peso: {
    viewModel: buildPesoViewModel([]), pesoKgInput: '', observacaoInput: '', selectedDate: new Date('2026-09-12T10:00:00.000Z'),
    errorMessage: null, feedbackMessage: null, isLoading: false, isSubmitting: false, deletingId: null,
  },
  statsState: { stats: null, isLoading: false },
  isExporting: false, isResetting: false, isBackingUp: false, isImporting: false,
  onExportar: vi.fn(), onReset, onBackup: vi.fn(), onImport: vi.fn(),
  backupSection: createElement('Text', null, 'CONTA'), ...over,
}) as unknown as Parameters<typeof PerfilScreen>[0];

let r: ReactTestRenderer;
const nos = (tipo: string) => r.root.findAll((n) => (n.type as unknown) === tipo);
const textos = () => nos('Text').map((n) => n.props.children as unknown);
const estilo = (no: { props: Record<string, unknown> }) => {
  const s = typeof no.props.style === 'function' ? (no.props.style as (e: object) => unknown)({ pressed: false }) : no.props.style;
  return Object.assign({}, ...[s].flat(5).filter(Boolean)) as Record<string, unknown>;
};
const botao = (texto: string) => nos('Pressable').find((n) => n.findAll((f) => (f.type as unknown) === 'Text' && f.props.children === texto).length > 0)!;
const tocar = (no: { props: Record<string, unknown> }) => act(async () => { (no.props.onPress as () => void)(); });
const abrir = () => tocar(nos('Pressable').find((n) => n.props.accessibilityLabel === 'perfil.config.title')!);

beforeEach(async () => {
  onReset.mockClear();
  await act(async () => { r = TestRenderer.create(createElement(PerfilScreen, props())); });
});

describe('Configurações', () => {
  it('abre no lugar do Perfil, e Voltar devolve ao Perfil', async () => {
    expect(textos()).not.toContain('CONTA');
    await abrir();
    expect(textos()).toContain('perfil.config.title');
    expect(textos()).not.toContain('Ana');
    expect(textos()).not.toContain('perfil.medidas.title');

    await tocar(botao('common.back'));
    expect(textos()).toContain('Ana');
    expect(textos()).not.toContain('CONTA');
  });

  it('lista na ordem: aparência, dados, conta e, por último, apagar o histórico', async () => {
    await abrir();
    const posicoes = ['perfil.config.aparencia', 'perfil.config.dados', 'CONTA', 'perfil.config.apagarHistorico'].map((x) => textos().indexOf(x));
    expect(posicoes).not.toContain(-1);
    expect(posicoes).toEqual([...posicoes].sort((a, b) => a - b));
    expect(textos().at(-1)).toBe('perfil.config.apagarHistorico');
  });

  it('apagar é vermelho, fica fora das listas e só vale depois da confirmação', async () => {
    await abrir();
    const apagar = botao('perfil.config.apagarHistorico');
    expect(estilo(apagar).borderColor).toBe('error');
    await tocar(apagar);
    expect(onReset).not.toHaveBeenCalled();
    const pergunta = nos('ConfirmDialog').find((n) => n.props.visible)!;
    await act(async () => { (pergunta.props.onConfirm as () => void)(); });
    expect(onReset).toHaveBeenCalledOnce();
  });

  it('tudo o que se toca tem pelo menos 48 de altura', async () => {
    await abrir();
    for (const no of nos('Pressable')) expect(estilo(no).minHeight).toBeGreaterThanOrEqual(48);
  });

  it('as superfícies são as neutras do tema: o laranja fica só na opção escolhida', async () => {
    await abrir();
    const fundos = [...nos('View'), ...nos('Pressable')].map((n) => estilo(n).backgroundColor).filter(Boolean);
    expect(fundos.filter((cor) => cor === 'accent')).toHaveLength(1);
    expect(new Set(fundos)).toEqual(new Set(['accent', 'card', 'cardAlt', 'cardBorder']));
  });
});

it('pedido de abrir o peso com Configurações aberta volta ao Perfil com o peso aberto', async () => {
  await abrir();
  await act(async () => { r.update(createElement(PerfilScreen, props({ abrirPesoSinal: 1 }))); });
  expect(textos()).toContain('peso.form.pesoKgLabel');
  // E o pedido vale uma vez: abrir e fechar Configurações depois não mexe no Perfil.
  await abrir();
  expect(textos()).toContain('perfil.config.title');
});
