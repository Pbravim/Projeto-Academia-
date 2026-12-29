import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { RegistroPesoPrimitives } from '../../../domain/peso/entities/RegistroPeso';
import { buildPesoEvolucaoViewModel } from '../../peso/presenters/buildPesoEvolucaoViewModel';
import { buildPesoViewModel } from '../../peso/presenters/buildPesoViewModel';
import { TabActivityContext } from '../../shared/tabActivity';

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

/** #171: a aba do Perfil fica montada; ao reabrir, a tela volta ao topo. */
describe('PerfilScreen — reabre no topo (#171)', () => {
  it('rola para o topo cada vez que a aba volta a ficar ativa', async () => {
    const scrollTo = vi.fn();
    const arvore = (ativa: boolean) =>
      createElement(TabActivityContext.Provider, { value: ativa }, createElement(PerfilScreen, baseProps()));
    let renderer!: ReactTestRenderer;
    await act(async () => {
      // Os tipos locais do react-test-renderer não declaram as opções; createNodeMock fornece a ref do ScrollView.
      const criar = TestRenderer.create as unknown as (el: unknown, opcoes: unknown) => ReactTestRenderer;
      renderer = criar(arvore(false), {
        createNodeMock: (el: { type: unknown }) => (el.type === 'ScrollView' ? { scrollTo, scrollToEnd: vi.fn() } : null),
      });
    });
    expect(scrollTo).not.toHaveBeenCalled();

    await act(async () => { renderer.update(arvore(true)); });
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ y: 0, animated: false });

    await act(async () => { renderer.update(arvore(false)); });
    await act(async () => { renderer.update(arvore(true)); });
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });
});
