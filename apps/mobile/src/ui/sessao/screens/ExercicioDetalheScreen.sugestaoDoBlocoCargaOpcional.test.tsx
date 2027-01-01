import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { ExercicioDetalheScreen } from './ExercicioDetalheScreen';

/**
 * #286: a troca de exercício mantém o tipo de registro do original. Um exercício de carga opcional
 * que herda `reps_load` não pode receber a "Sugestão do bloco", que manda subir carga.
 */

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
vi.mock('../components/SugestaoDoBloco', () => ({ SugestaoDoBloco: host('SugestaoDoBloco') }));
vi.mock('../components/UltimaSessaoCard', () => ({ UltimaSessaoCard: host('UltimaSessaoCard') }));
vi.mock('../../exercises/components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: host('ExerciseMediaViewer') }));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: host('ConfirmDialog') }));
vi.mock('../../shared/hooks/useAndroidBack', () => ({ useAndroidBack: vi.fn() }));
vi.mock('../../shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(colors), useTheme: () => colors };
});
vi.mock('../../shared/i18n', () => ({ useT: () => (key: string) => key, useLocale: () => 'pt-BR' }));

async function sugestoesDoBloco(exercicioId: string): Promise<number> {
  const fn = () => vi.fn().mockResolvedValue(undefined);
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(createElement(ExercicioDetalheScreen, {
      sessaoExercicio: {
        id: 'se1', sessaoTreinoId: 's1', exercicioId, nomeSnapshot: 'Exercício', grupoMuscularSnapshot: 'Grupo',
        equipamentoSnapshot: null, nomeOriginalSnapshot: 'Rosca Direta', realizado: false, seriesRecomendadas: 3,
        execucoesRecomendadas: 12, cargaPadrao: null, tempoDescansoSegundos: null, metodo: 'normal', grupoId: null,
        trackingTypeSnapshot: 'reps_load', duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null,
        intensidadeRecomendada: null,
      } as never,
      series: [], sugestao: null, isLastExercicio: false, mediaOnline: null, mediaLocal: null,
      onRegistrarSerie: fn(), onRegistrarSeriesEmLote: fn(), onDeleteSerie: fn(), onUpdateSerie: fn(),
      onToggleRealizado: fn(), onAbrirSubstituicao: fn(), onAtualizarMetodo: fn(),
      onRegistrarSegmento: vi.fn().mockResolvedValue(true), onRemoverSegmento: fn(),
      onProximoExercicio: vi.fn(), onFinalizarSessao: vi.fn(), onBack: vi.fn(),
    }));
  });
  return renderer.root.findAll((n) => n.type === ('SugestaoDoBloco' as never)).length;
}

describe('ExercicioDetalheScreen — sugestão do bloco e carga opcional (#286)', () => {
  it('exercício comum de carga e repetições mostra a sugestão do bloco', async () => {
    expect(await sugestoesDoBloco('exercicio-comum')).toBe(1);
  });

  it('rosca de punho que herdou carga e repetições numa troca não mostra a sugestão do bloco', async () => {
    expect(await sugestoesDoBloco('seed-ex-284')).toBe(0);
  });
});
