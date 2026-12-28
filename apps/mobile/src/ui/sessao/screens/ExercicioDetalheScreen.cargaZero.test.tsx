import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { SerieComSegmentos } from '../../../application/sessoes/use-cases/GetSessaoDetalheUseCase';

import { ExercicioDetalheScreen } from './ExercicioDetalheScreen';

/** #168: série sem carga (0 kg) nunca ganha a estrela de recorde. */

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

const serie = (id: string, ordem: number, cargaKg: number, repeticoes: number): SerieComSegmentos => ({
  id, sessaoExercicioId: 'se1', tipoSerie: 'valida', ordem, cargaKg, repeticoes,
  observacao: null, duracaoSegundos: null, distanciaMetros: null, intensidade: null,
});

async function estrelas(series: SerieComSegmentos[]): Promise<number> {
  let renderer!: ReactTestRenderer;
  const fn = () => vi.fn().mockResolvedValue(undefined);
  await act(async () => {
    renderer = TestRenderer.create(createElement(ExercicioDetalheScreen, {
      sessaoExercicio: {
        id: 'se1', sessaoTreinoId: 's1', exercicioId: 'ex1', ordem: 0, nomeSnapshot: 'Flexão',
        grupoMuscularSnapshot: 'peito', categoriaSnapshot: 'composto', equipamentoSnapshot: null,
        musculoAlvoSnapshot: [], movementPatternSnapshot: null, realizado: false,
        seriesRecomendadas: null, execucoesRecomendadas: 8, cargaPadrao: null, tempoDescansoSegundos: null,
        metodo: 'normal', grupoId: null, trackingTypeSnapshot: 'reps_load',
        duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null, intensidadeRecomendada: null,
        substituidoPorExercicioId: null, substituicaoMotivo: null, nomeOriginalSnapshot: null,
      } as never,
      series,
      sugestao: null,
      isLastExercicio: false,
      mediaOnline: null,
      mediaLocal: null,
      onRegistrarSerie: fn(), onRegistrarSeriesEmLote: fn(), onDeleteSerie: fn(), onUpdateSerie: fn(),
      onToggleRealizado: fn(), onAbrirSubstituicao: fn(), onAtualizarMetodo: fn(),
      onRegistrarSegmento: vi.fn().mockResolvedValue(true), onRemoverSegmento: fn(),
      onProximoExercicio: vi.fn(), onFinalizarSessao: vi.fn(), onBack: vi.fn(),
    }));
  });
  return renderer.root.findAll((n) => n.type === ('Text' as never) && n.props.children === '★').length;
}

describe('ExercicioDetalheScreen — estrela de recorde e carga 0 kg (#168)', () => {
  it('não marca a primeira série de 0 kg', async () => {
    expect(await estrelas([serie('a', 1, 0, 8)])).toBe(0);
  });

  it('não marca nenhuma série quando todas são de 0 kg', async () => {
    expect(await estrelas([serie('a', 1, 0, 8), serie('b', 2, 0, 12)])).toBe(0);
  });

  it('continua marcando a melhor série com carga', async () => {
    expect(await estrelas([serie('a', 1, 0, 8), serie('b', 2, 20, 8)])).toBe(1);
    expect(await estrelas([serie('a', 1, 40, 8), serie('b', 2, 50, 8)])).toBe(1);
  });
});
