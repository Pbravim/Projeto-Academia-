import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { createElement, type ReactElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { RecordesPessoaisScreen } from '../dashboard/screens/RecordesPessoaisScreen';
import { buildExerciseCatalogViewModel } from '../exercises/presenters/buildExerciseCatalogViewModel';
import { HistoricoProgressaoPanel } from '../historico/components/HistoricoProgressaoPanel';
import { HistoricoExercicioScreen } from '../historico/screens/HistoricoExercicioScreen';
import { ResumoRecomendacao } from '../prescricoes/PrescricaoUi';

import { ptBR } from './i18n/translations/pt-BR';

/** #170: o mesmo peso aparecia como "84,9 kg" numa tela e "84.9 kg" em outra. */

const host = vi.hoisted(
  () => (nome: string) => (props: Record<string, unknown>) => createElement(nome, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), BackHandler: { addEventListener: () => ({ remove: () => {} }) }, Modal: host('Modal'),
  Pressable: host('Pressable'), ScrollView: host('ScrollView'), StyleSheet: { create: (s: unknown) => s }, Text: host('Text'),
  TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('./LineChart', () => ({ LineChart: host('LineChart') }));
vi.mock('./components/SessionSeriesTable', () => ({ SessionSeriesTable: host('SessionSeriesTable') }));
vi.mock('./i18n', () => ({ useT: () => (chave: string) => chave, useLocale: () => 'pt-BR' }));
vi.mock('./theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));

async function montar(elemento: ReactElement): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(elemento); });
  return r;
}
const textos = (r: ReactTestRenderer) => r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => [n.props.children].flat().join(''));
const grafico = (r: ReactTestRenderer) => r.root.find((n) => (n.type as unknown) === 'LineChart').props.formatValue as (v: number) => string;

describe('peso com a vírgula do português (#170)', () => {
  it('no gráfico do histórico do exercício', async () => {
    const r = await montar(createElement(HistoricoExercicioScreen, {
      viewModel: { exercicioNome: 'Supino', sessionRows: [], emptyStateMessage: null, rm1ChartPoints: [{ value: 84.9, label: '01/01' }], plateau: null },
      isLoading: false, errorMessage: null, onRetry: vi.fn(), onBack: vi.fn(),
    } as unknown as Parameters<typeof HistoricoExercicioScreen>[0]));
    expect(grafico(r)(84.9)).toBe('84,9 kg');
  });

  it('no painel de progressão, sem perder o "~" do valor aproximado', async () => {
    const r = await montar(createElement(HistoricoProgressaoPanel, {
      progressao: {
        records: [{ label: 'a', value: 'b' }],
        charts: { carga: [{ value: 42.5, label: '1' }], volume: [], e1rm: [{ value: 90.1, label: '1', aproximado: true }] },
      },
    } as unknown as Parameters<typeof HistoricoProgressaoPanel>[0]));
    expect(grafico(r)(42.5)).toBe('42,5 kg');
    await act(async () => { r.root.find((n) => (n.type as unknown) === 'Pressable' && n.props.accessibilityLabel === 'progressao.e1rm').props.onPress(); });
    expect(grafico(r)(90.1)).toBe('~90,1 kg');
  });

  it('nos recordes pessoais, na ficha do personal e no catálogo', async () => {
    const recordes = [{ exercicioNome: 'Supino', melhorOrmKg: 101.3 }] as Parameters<typeof RecordesPessoaisScreen>[0]['recordes'];
    expect(textos(await montar(createElement(RecordesPessoaisScreen, { recordes, onBack: vi.fn() })))).toContain('101,3 kg');
    expect(textos(await montar(createElement(ResumoRecomendacao, { recomendacao: { cargaKg: 12.5 } })))).toEqual(['12,5 kg']);

    const exercicio = { id: 'e1', name: 'Supino', groupMuscles: ['Peito'], category: null, equipment: null, nameVariations: [], createdAt: '', updatedAt: '' };
    const vm = buildExerciseCatalogViewModel(
      [exercicio] as unknown as Parameters<typeof buildExerciseCatalogViewModel>[0],
      new Map([['e1', { cargaKg: 22.5, repeticoes: 8 }]]) as unknown as Parameters<typeof buildExerciseCatalogViewModel>[1], 'nome', 'pt-BR',
    );
    expect(JSON.stringify(vm)).toContain('22,5 kg');
  });

  it('a unidade sempre vem separada do número', () => {
    expect(JSON.stringify(ptBR)).not.toMatch(/%\{\w+\}kg/);
  });

  it('nenhuma tela monta "kg" com o número cru', () => {
    const arquivos = (pasta: string): string[] => readdirSync(pasta, { withFileTypes: true }).flatMap((f) => (
      f.isDirectory() ? arquivos(join(pasta, f.name)) : /\.tsx?$/.test(f.name) && !f.name.includes('.test.') ? [join(pasta, f.name)] : []));
    // `${serie.cargaKg} kg` ou `{r.melhorOrmKg} kg`: só um caminho de propriedades entre as chaves, sem formatador.
    const cru = /\{(?:\w+(?:\[\d+\])?\.)*(?:v|cargaKg|cargaMaximaKg|melhorOrm\w*|pesoKg)\} kg/;
    const achados = arquivos(join(process.cwd(), 'src/ui')).flatMap((arquivo) => readFileSync(arquivo, 'utf8').split('\n')
      .filter((linha) => cru.test(linha)).map((linha) => `${arquivo}: ${linha.trim().slice(0, 80)}`));
    expect(achados).toEqual([]);
  });
});
