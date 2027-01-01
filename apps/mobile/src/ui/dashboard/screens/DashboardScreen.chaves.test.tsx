import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';

import { DashboardScreen } from './DashboardScreen';

/** Treino renomeado tem um cartão por nome, todos com o mesmo treino por trás: cada cartão precisa de chave própria. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), ScrollView: host('ScrollView'), Modal: host('Modal'),
  ActivityIndicator: host('ActivityIndicator'), FlatList: host('FlatList'), StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('@expo/vector-icons', () => ({ Ionicons: host('Ionicons') }));
vi.mock('react-native-svg', () => ({
  default: host('Svg'), Circle: host('Circle'), Defs: host('Defs'), LinearGradient: host('LinearGradient'), Path: host('Path'), Stop: host('Stop'),
}));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));
vi.mock('../../shared/i18n', () => ({ useT: () => (chave: string) => chave, useLocale: () => 'pt-BR' }));

it('nenhuma chave se repete na lista de evolução por treino', async () => {
  const grupo = (treinoId: string | null, treinoNome: string) => ({ treinoId, treinoNome, sessoes: [], sessoesArquivadas: [] });
  const stats = {
    totalSessoes: 4, sessoesUltimoMes: 4, aderenciaSemanal: [], aderenciaMensal: [], aderenciaAnual: [], recordesPessoais: [],
    evolucaoPorTreino: [grupo(null, ''), grupo('tr-1', 'Nome antigo'), grupo('tr-1', 'Nome novo'), grupo('tr-2', 'Outro')],
  };
  const props = { stats, isLoading: false, isResetting: false, isExporting: false, errorMessage: null } as unknown as Parameters<typeof DashboardScreen>[0];
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(createElement(DashboardScreen, props)); });

  const lista = r.root.find((n) => (n.type as unknown) === 'FlatList');
  const chaves = (lista.props.data as unknown[]).map((item, i) => lista.props.keyExtractor(item, i) as string);
  expect(new Set(chaves).size).toBe(4);
});
