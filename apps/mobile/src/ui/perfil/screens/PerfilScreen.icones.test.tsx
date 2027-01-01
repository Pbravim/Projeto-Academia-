import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { buildPesoViewModel } from '../../peso/presenters/buildPesoViewModel';

import { PerfilScreen } from './PerfilScreen';

/** #273 B1: emoji muda de desenho em cada aparelho; o resto do app usa ícones vetoriais. */

const host = vi.hoisted(
  () => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Image: host('Image'), KeyboardAvoidingView: host('KeyboardAvoidingView'), Platform: { OS: 'android' },
  Pressable: host('Pressable'), ScrollView: host('ScrollView'), StyleSheet: { create: (s: unknown) => s }, Text: host('Text'),
  TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('@react-native-community/datetimepicker', () => ({ default: host('DateTimePicker') }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: host('Ionicons') }));
vi.mock('../../shared/LineChart', () => ({ LineChart: () => null }));
vi.mock('../../shared/components/AderenciaCard', () => ({ AderenciaCard: () => null }));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: () => null }));
vi.mock('./ConfiguracoesScreen', () => ({ ConfiguracoesScreen: () => null }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));
vi.mock('../../shared/i18n', () => ({ useT: () => (chave: string) => chave, useLocale: () => 'pt-BR' }));

const props = {
  perfil: { displayName: 'Ana', photoUri: null, onSaveName: vi.fn(), onPickPhoto: vi.fn() },
  peso: {
    viewModel: buildPesoViewModel([{ id: 'r1', pesoKg: 80.5, dataRegistro: '2026-09-01T10:00:00.000Z', observacao: null }]),
    pesoKgInput: '', observacaoInput: '', selectedDate: new Date('2026-09-12T10:00:00.000Z'), errorMessage: null, feedbackMessage: null,
    isLoading: false, isSubmitting: false, deletingId: null,
  },
  statsState: {
    isLoading: false,
    stats: {
      totalSessoes: 3, sessoesUltimoMes: 3, aderenciaSemanal: [], aderenciaMensal: [], aderenciaAnual: [],
      evolucaoPorTreino: [{ treinoId: 't1', treinoNome: 'Treino A', sessoes: [{}] }],
      recordesPessoais: [{ exercicioNome: 'Triceps na Polia', melhorOrmKg: 42.5 }],
    },
  },
} as unknown as Parameters<typeof PerfilScreen>[0];

describe('PerfilScreen — ícones', () => {
  let r: ReactTestRenderer;
  beforeEach(async () => { await act(async () => { r = TestRenderer.create(createElement(PerfilScreen, props)); }); });
  const textos = () => r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => [n.props.children].flat().filter((f) => typeof f === 'string').join(''));
  const icones = () => r.root.findAll((n) => (n.type as unknown) === 'Ionicons').map((n) => n.props.name);

  it('treino favorito, melhor recorde e peso atual usam ícones vetoriais', () => {
    expect(textos().filter((t) => /🏆|💪|⚖ /u.test(t))).toEqual([]);
    expect(icones()).toEqual(expect.arrayContaining(['trophy-outline', 'barbell-outline', 'scale-outline']));
    expect(textos()).toContain('80,5 kg');
  });

  it('o nome do melhor recorde ganha acento (#170)', () => {
    expect(textos()).toContain('Tríceps na Polia');
  });
});
