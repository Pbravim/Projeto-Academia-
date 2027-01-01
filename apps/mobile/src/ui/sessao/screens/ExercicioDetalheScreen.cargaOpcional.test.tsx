import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { SerieComSegmentos } from '../../../application/sessoes/use-cases/GetSessaoDetalheUseCase';

import { ExercicioDetalheScreen } from './ExercicioDetalheScreen';

/** #286: campo de carga opcional só nos exercícios que aceitam peso, elástico ou cabo. */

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

const ROTULO = 'sessao.common.cargaOpcionalLabel';

const serie = (cargaKg: number | null): SerieComSegmentos => ({
  id: 'a', sessaoExercicioId: 'se1', tipoSerie: 'valida', ordem: 1, cargaKg, repeticoes: 12,
  observacao: null, duracaoSegundos: null, distanciaMetros: null, intensidade: null,
});

async function render(exercicioId: string, series: SerieComSegmentos[] = [], cargaPadrao: number | null = null) {
  const onRegistrarSerie = vi.fn().mockResolvedValue(undefined);
  const fn = () => vi.fn().mockResolvedValue(undefined);
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(createElement(ExercicioDetalheScreen, {
      sessaoExercicio: {
        id: 'se1', sessaoTreinoId: 's1', exercicioId, nomeSnapshot: 'Punho', grupoMuscularSnapshot: 'Reabilitacao',
        equipamentoSnapshot: null, nomeOriginalSnapshot: null, realizado: false, seriesRecomendadas: 3,
        execucoesRecomendadas: 12, cargaPadrao, tempoDescansoSegundos: null, metodo: 'normal', grupoId: null,
        trackingTypeSnapshot: 'reps_only', duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null,
        intensidadeRecomendada: null,
      } as never,
      series, sugestao: null, isLastExercicio: false, mediaOnline: null, mediaLocal: null,
      onRegistrarSerie, onRegistrarSeriesEmLote: fn(), onDeleteSerie: fn(), onUpdateSerie: fn(),
      onToggleRealizado: fn(), onAbrirSubstituicao: fn(), onAtualizarMetodo: fn(),
      onRegistrarSegmento: vi.fn().mockResolvedValue(true), onRemoverSegmento: fn(),
      onProximoExercicio: vi.fn(), onFinalizarSessao: vi.fn(), onBack: vi.fn(),
    }));
  });
  const campos = () => renderer.root.findAll((n) => n.type === ('TextInput' as never) && n.props.accessibilityLabel === ROTULO);
  const registrar = async () => {
    const botao = renderer.root.find((n) => n.type === ('Pressable' as never)
      && n.findAll((f) => f.type === ('Text' as never) && String(f.props.children).includes('registrarSerie')).length > 0);
    await act(async () => { botao.props.onPress(); });
  };
  return { campos, registrar, onRegistrarSerie };
}

describe('ExercicioDetalheScreen — carga opcional (#286)', () => {
  it('punho registra a carga digitada', async () => {
    const tela = await render('seed-ex-285');
    await act(async () => { tela.campos()[0].props.onChangeText('2,5'); });

    await tela.registrar();

    expect(tela.onRegistrarSerie).toHaveBeenCalledWith(expect.objectContaining({ repeticoes: 12, cargaKg: 2.5 }));
  });

  it('com o campo vazio registra só as repetições', async () => {
    const tela = await render('seed-ex-285');
    expect(tela.campos()[0].props.value).toBe('');

    await tela.registrar();

    expect(tela.onRegistrarSerie).toHaveBeenCalledWith(expect.objectContaining({ repeticoes: 12, cargaKg: undefined }));
  });

  it('depois de uma série sem carga o campo reabre vazio, mesmo com carga padrão', async () => {
    const tela = await render('seed-ex-285', [serie(null)], 3);

    expect(tela.campos()[0].props.value).toBe('');
  });

  it('exercício só de peso corporal não pede carga', async () => {
    const tela = await render('seed-ex-269');

    expect(tela.campos()).toHaveLength(0);
    await tela.registrar();
    expect(tela.onRegistrarSerie.mock.calls[0][0].cargaKg).toBeUndefined();
  });
});
