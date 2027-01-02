import { createElement, type ReactElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { ExecucaoExercicio } from '../../../domain/historico/repositories/HistoricoRepository';
import type { RegraProgressao } from '../../../domain/plano/entities/Plano';
import { RegraDoBlocoContext } from '../../shared/regraDoBloco';
import { SessaoProgressaoContext } from '../components/SessaoProgressaoContext';

import { ExercicioDetalheScreen } from './ExercicioDetalheScreen';

/** #315, fatia 1: sugestão sem histórico, "Usar" durante a gravação e rolagem na troca de exercício. */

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

function execucao(cargaKg: number): ExecucaoExercicio {
  return {
    sessaoTreinoId: 's0', dataExecucao: '2026-12-28T10:00:00.000Z',
    series: [0, 1, 2].map((ordem) => ({ id: `x${ordem}`, ordem, cargaKg, repeticoes: 12, tipoSerie: 'valida' })),
  } as unknown as ExecucaoExercicio;
}

interface Opcoes {
  regra: RegraProgressao | null;
  /** `null`: histórico ainda não lido. */
  historico?: ExecucaoExercicio[] | null;
  onRegistrarSerie?: () => Promise<undefined>;
}

function tela({ regra, historico = [execucao(20)], onRegistrarSerie }: Opcoes, id = 'se1') {
  const fn = () => vi.fn().mockResolvedValue(undefined);
  return createElement(RegraDoBlocoContext.Provider, { value: regra },
    createElement(SessaoProgressaoContext.Provider, { value: historico ? new Map([[id, historico]]) : null },
      createElement(ExercicioDetalheScreen, {
        sessaoExercicio: {
          id, sessaoTreinoId: 's1', exercicioId: 'ex1', nomeSnapshot: 'Supino', grupoMuscularSnapshot: 'peito',
          equipamentoSnapshot: null, nomeOriginalSnapshot: null, realizado: false, seriesRecomendadas: 3,
          execucoesRecomendadas: 8, execucoesMaximas: 12, cargaPadrao: 30, tempoDescansoSegundos: null, metodo: 'normal',
          grupoId: null, trackingTypeSnapshot: 'reps_load', duracaoRecomendadaSegundos: null,
          distanciaRecomendadaMetros: null, intensidadeRecomendada: null,
        } as never,
        series: [], sugestao: { cargaSugerida: 32.5, motivo: 'progressao' }, isLastExercicio: false,
        mediaOnline: null, mediaLocal: null,
        onRegistrarSerie: onRegistrarSerie ?? fn(), onRegistrarSeriesEmLote: fn(), onDeleteSerie: fn(), onUpdateSerie: fn(),
        onToggleRealizado: fn(), onAbrirSubstituicao: fn(), onAtualizarMetodo: fn(),
        onRegistrarSegmento: vi.fn().mockResolvedValue(true), onRemoverSegmento: fn(),
        onProximoExercicio: vi.fn(), onFinalizarSessao: vi.fn(), onBack: vi.fn(),
      })));
}

async function render(opcoes: Opcoes, createNodeMock?: (el: { type: unknown }) => unknown) {
  let r!: ReactTestRenderer;
  await act(async () => {
    // Os tipos locais do react-test-renderer não declaram as opções; createNodeMock fornece a ref do ScrollView.
    const criar = TestRenderer.create as (el: ReactElement, opcoes?: unknown) => ReactTestRenderer;
    r = criar(tela(opcoes), createNodeMock ? { createNodeMock } : undefined);
  });
  return r;
}

const textos = (r: ReactTestRenderer) =>
  r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => [n.props.children].flat().join(''));
const botao = (r: ReactTestRenderer, texto: string) =>
  r.root.findAll((n) => (n.type as unknown) === 'Pressable'
    && n.findAll((f) => (f.type as unknown) === 'Text' && f.props.children === texto).length > 0)[0];
const usar = (r: ReactTestRenderer) => botao(r, 'sessao.detalhe.usarSugestao');

describe('ExercicioDetalheScreen — +2,5 kg com bloco com regra (#315)', () => {
  it.each(['dupla', 'linear', 'deload'] as const)('%s com histórico não lido: nenhuma sugestão', async (regra) => {
    const r = await render({ regra, historico: null });
    expect(usar(r)).toBeUndefined();
  });

  it.each([0, 1])('deload sem carga calculável (última %s kg): nenhuma sugestão', async (cargaKg) => {
    const r = await render({ regra: 'deload', historico: [execucao(cargaKg)] });
    expect(usar(r)).toBeUndefined();
  });

  it('sem regra e histórico não lido: mantém a de +2,5 kg', async () => {
    const r = await render({ regra: null, historico: null });
    expect(textos(r).some((t) => t.includes('progressao'))).toBe(true);
  });
});

describe('ExercicioDetalheScreen — "Usar" durante a gravação (#315)', () => {
  it.each([['bloco', 'dupla'], ['+2,5 kg', null]] as const)('%s: trava enquanto grava e libera depois', async (_nome, regra) => {
    let gravar!: () => void;
    const onRegistrarSerie = () => new Promise<undefined>((ok) => { gravar = () => ok(undefined); });
    const r = await render({ regra, onRegistrarSerie });
    expect(usar(r)!.props.disabled).toBe(false);

    await act(async () => { botao(r, 'sessao.detalhe.registrarSerieBtn')!.props.onPress(); });
    expect(usar(r)!.props.disabled).toBe(true);
    expect(usar(r)!.props.accessibilityState).toEqual({ disabled: true });

    await act(async () => { gravar(); });
    expect(usar(r)!.props.disabled).toBe(false);
  });
});

describe('ExercicioDetalheScreen — troca de exercício (#315)', () => {
  it('volta ao topo quando o exercício muda, e só então', async () => {
    const scrollTo = vi.fn();
    const r = await render({ regra: null }, (el) => (el.type === 'ScrollView' ? { scrollTo } : null));
    scrollTo.mockClear();
    await act(async () => { r.update(tela({ regra: null })); });
    expect(scrollTo).not.toHaveBeenCalled();
    await act(async () => { r.update(tela({ regra: null }, 'se2')); });
    expect(scrollTo).toHaveBeenCalledWith({ y: 0, animated: false });
  });
});
