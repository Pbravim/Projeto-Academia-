import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { SessaoExercicioPrimitives } from '../../../domain/sessoes/entities/SessaoExercicio';
import { prescricaoText } from '../../prescricoes/prescricaoText';

import { ExercicioCard } from './ExercicioCard';

const host = vi.hoisted(() => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('../../exercises/components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: host('ExerciseMediaViewer') }));
vi.mock('../../exercises/exerciseMetadataLabels', () => ({ metadataLabel: (_kind: string, value: string) => value }));
vi.mock('../../shared/exerciseMedia', () => ({ resolveThumbSource: () => null, resolveThumbSourceOrPlaceholder: () => ({ uri: 'p' }) }));
vi.mock('../../shared/metodoPresentation', () => ({ METODO_CONFIG: {}, metodoLabel: (m: string) => m }));
vi.mock('../../shared/theme', () => ({ useTheme: () => ({}) }));
vi.mock('../../shared/i18n', () => ({ useT: () => (key: string) => key, useLocale: () => 'pt-BR' }));

const daFicha = {
  id: 's:remada', sessaoTreinoId: 's', realizado: false, metodo: 'normal', nomeSnapshot: 'Remada', grupoMuscularSnapshot: 'Costas',
  categoriaSnapshot: '', nomeOriginalSnapshot: null, seriesRecomendadas: null, execucoesRecomendadas: null,
  duracaoRecomendadaSegundos: null, cargaPadrao: 20,
} as unknown as SessaoExercicioPrimitives;

async function avisa(mudanca: Partial<SessaoExercicioPrimitives>) {
  let ui!: ReactTestRenderer;
  await act(async () => {
    ui = TestRenderer.create(createElement(ExercicioCard, { sessaoExercicio: { ...daFicha, ...mudanca }, series: [], onPress: vi.fn() }));
  });
  const achou = ui.root.findAll((node) => String(node.type) === 'Text' && node.props.children === prescricaoText['pt-BR'].semSeriesNemRepeticoes);
  await act(async () => { ui.unmount(); });
  return achou.length > 0;
}

describe('ExercicioCard de sessão de ficha', () => {
  it('diz que séries e repetições não vieram', async () => {
    expect(await avisa({})).toBe(true);
  });

  it('não avisa quando há séries, repetições ou duração', async () => {
    expect(await avisa({ seriesRecomendadas: 3 })).toBe(false);
    expect(await avisa({ execucoesRecomendadas: 10 })).toBe(false);
    expect(await avisa({ duracaoRecomendadaSegundos: 30 })).toBe(false);
  });

  it('não avisa em exercício do treino próprio', async () => {
    expect(await avisa({ id: 'avulso' })).toBe(false);
  });
});
