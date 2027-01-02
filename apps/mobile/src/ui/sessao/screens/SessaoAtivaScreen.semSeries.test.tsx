import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { SessaoExercicioComSeries } from '../../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import { prescricaoText } from '../../prescricoes/prescricaoText';
import type { SessaoAtivaControllerState } from '../hooks/useSessaoAtivaController';

import { SessaoAtivaScreen } from './SessaoAtivaScreen';

const host = vi.hoisted(() => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), ScrollView: host('ScrollView'), Pressable: host('Pressable'), StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('../../exercises/components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: host('ExerciseMediaViewer') }));
vi.mock('../../exercises/exerciseMetadataLabels', () => ({ metadataLabel: (_kind: string, value: string) => value }));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: host('ConfirmDialog') }));
vi.mock('../../shared/exerciseMedia', () => ({ resolveThumbSource: () => null, resolveThumbSourceOrPlaceholder: () => ({ uri: 'p' }) }));
vi.mock('../components/AddExercicioSection', () => ({ AddExercicioSection: host('AddExercicioSection') }));
vi.mock('../components/ExercicioCard', () => ({ ExercicioCard: host('ExercicioCard') }));
vi.mock('../components/SubstituirExercicioModal', () => ({ SubstituirExercicioModal: host('SubstituirExercicioModal') }));
vi.mock('./BiSetDetalheScreen', () => ({ BiSetDetalheScreen: host('BiSetDetalheScreen') }));
vi.mock('./ExercicioDetalheScreen', () => ({ ExercicioDetalheScreen: host('ExercicioDetalheScreen') }));
vi.mock('../../shared/theme', () => ({ useTheme: () => ({ textSecondary: 'textSecondary' }) }));
vi.mock('../../shared/i18n', () => ({ useT: () => (key: string) => key, useLocale: () => 'pt-BR' }));

const TEXTO = prescricaoText['pt-BR'].semSeriesNemRepeticoes;

/** Linha de sessão de ficha: o id começa pelo id da sessão. */
function linha(nome: string, mudanca: Record<string, unknown> = {}): SessaoExercicioComSeries {
  return {
    sessaoExercicio: {
      id: `s:${nome}`, sessaoTreinoId: 's', exercicioId: nome, nomeSnapshot: nome, grupoMuscularSnapshot: 'Costas', categoriaSnapshot: '',
      realizado: false, metodo: 'normal', grupoId: 'g1', seriesRecomendadas: null, execucoesRecomendadas: null,
      duracaoRecomendadaSegundos: null, ...mudanca,
    } as never,
    series: [], mediaOnline: null, mediaLocal: null,
  };
}

/** Quantas vezes o aviso aparece na sessão, e com que cor. */
async function avisos(exercicios: SessaoExercicioComSeries[]) {
  const estado = {
    detalhe: { sessao: { treinoNomeSnapshot: 'Ficha', dataHoraInicio: '2026-12-01T10:00:00.000Z' }, exercicios },
    sugestoes: {}, availableExercises: [], exclusoesPendentes: [], candidatosSubstituicao: [],
  } as unknown as SessaoAtivaControllerState;
  let ui!: ReactTestRenderer;
  await act(async () => { ui = TestRenderer.create(createElement(SessaoAtivaScreen, estado)); });
  const cores = ui.root.findAll((node) => String(node.type) === 'Text' && node.props.children === TEXTO)
    .map((node) => node.props.style.color);
  await act(async () => { ui.unmount(); });
  return cores;
}

describe('sessão de ficha com exercícios em sequência', () => {
  it.each([2, 3, 4])('diz, por exercício do grupo de %i, que séries e repetições não vieram', async (total) => {
    const grupo = Array.from({ length: total }, (_, i) => linha(`e${i}`));
    expect(await avisos(grupo)).toEqual(Array(total).fill('textSecondary'));
  });

  it('avisa só o exercício do grupo que ficou sem nada', async () => {
    expect(await avisos([linha('a', { execucoesRecomendadas: 10 }), linha('b')])).toHaveLength(1);
  });

  it('não avisa quem recebeu na sessão as séries do grupo', async () => {
    expect(await avisos([linha('a', { seriesRecomendadas: 3 }), linha('b', { seriesRecomendadas: 3 })])).toHaveLength(0);
  });

  it('não avisa em grupo do treino próprio', async () => {
    expect(await avisos([linha('a', { id: 'avulso-a' }), linha('b', { id: 'avulso-b' })])).toHaveLength(0);
  });
});
