import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { ExecucaoExercicio } from '../../../domain/historico/repositories/HistoricoRepository';
import type { RegraProgressao } from '../../../domain/plano/entities/Plano';
import { RegraDoBlocoContext } from '../../shared/regraDoBloco';
import { SessaoProgressaoContext } from '../components/SessaoProgressaoContext';

import { ExercicioDetalheScreen } from './ExercicioDetalheScreen';

/** #315: uma só sugestão de carga na tela, sempre com um "Usar". */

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

function execucao(cargaKg: number, reps: number[]): ExecucaoExercicio {
  return {
    sessaoTreinoId: 's0', dataExecucao: '2026-12-28T10:00:00.000Z',
    series: reps.map((repeticoes, ordem) => ({ id: `x${ordem}`, ordem, cargaKg, repeticoes, tipoSerie: 'valida' })),
  } as unknown as ExecucaoExercicio;
}

async function render(regra: RegraProgressao | null, historico: ExecucaoExercicio[] = [execucao(20, [12, 12, 12])]) {
  const fn = () => vi.fn().mockResolvedValue(undefined);
  let r!: ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(
      createElement(RegraDoBlocoContext.Provider, { value: regra },
        createElement(SessaoProgressaoContext.Provider, { value: new Map([['se1', historico]]) },
          createElement(ExercicioDetalheScreen, {
            sessaoExercicio: {
              id: 'se1', sessaoTreinoId: 's1', exercicioId: 'ex1', nomeSnapshot: 'Supino', grupoMuscularSnapshot: 'peito',
              equipamentoSnapshot: null, nomeOriginalSnapshot: null, realizado: false, seriesRecomendadas: 3,
              execucoesRecomendadas: 8, execucoesMaximas: 12, cargaPadrao: 30, tempoDescansoSegundos: null, metodo: 'normal',
              grupoId: null, trackingTypeSnapshot: 'reps_load', duracaoRecomendadaSegundos: null,
              distanciaRecomendadaMetros: null, intensidadeRecomendada: null,
            } as never,
            series: [], sugestao: { cargaSugerida: 32.5, motivo: 'progressao' }, isLastExercicio: false,
            mediaOnline: null, mediaLocal: null,
            onRegistrarSerie: fn(), onRegistrarSeriesEmLote: fn(), onDeleteSerie: fn(), onUpdateSerie: fn(),
            onToggleRealizado: fn(), onAbrirSubstituicao: fn(), onAtualizarMetodo: fn(),
            onRegistrarSegmento: vi.fn().mockResolvedValue(true), onRemoverSegmento: fn(),
            onProximoExercicio: vi.fn(), onFinalizarSessao: vi.fn(), onBack: vi.fn(),
          }))),
    );
  });
  return r;
}

const textos = (r: ReactTestRenderer) =>
  r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => [n.props.children].flat().join(''));
const usar = (r: ReactTestRenderer) =>
  r.root.findAll((n) => (n.type as unknown) === 'Pressable'
    && n.findAll((f) => (f.type as unknown) === 'Text' && f.props.children === 'sessao.detalhe.usarSugestao').length > 0);
const seletores = (r: ReactTestRenderer) =>
  r.root.findAll((n) => (n.type as unknown) === 'PickerCarousel').map((p) => {
    const props = p.props as { selectedIndex: number; formatItem: (i: number) => string };
    return props.formatItem(props.selectedIndex);
  });

describe('ExercicioDetalheScreen — uma só sugestão de carga (#315)', () => {
  it('bloco com regra: mostra a do bloco e esconde a de +2,5 kg', async () => {
    const r = await render('dupla');
    expect(textos(r)).toContain('plano.sessao.sugestao');
    expect(textos(r).some((t) => t.includes('progressao'))).toBe(false);
    expect(usar(r)).toHaveLength(1);
  });

  it.each([
    ['sem bloco', null, undefined],
    ['bloco livre', 'livre', undefined],
    ['regra sem sessão anterior', 'dupla', []],
  ] as const)('%s: mostra só a de +2,5 kg, com "Usar"', async (_nome, regra, historico) => {
    const r = await render(regra, historico ? [...historico] : undefined);
    expect(textos(r)).not.toContain('plano.sessao.sugestao');
    expect(textos(r).some((t) => t.includes('progressao'))).toBe(true);
    expect(usar(r)).toHaveLength(1);
  });

  it('"Usar" do bloco preenche carga e repetições', async () => {
    const r = await render('dupla'); // 12 reps em 20 kg: sobe para 22,5 kg × 8
    const [botao] = usar(r);
    expect(botao!.props.accessibilityRole).toBe('button');
    expect(botao!.props.accessibilityLabel).toBe('sessao.detalhe.usarSugestaoA11y');
    await act(async () => { botao!.props.onPress(); });
    expect(seletores(r)).toEqual(['22,5', '8']);
  });

  it('"Usar" da de +2,5 kg preenche a carga', async () => {
    const r = await render(null);
    await act(async () => { usar(r)[0]!.props.onPress(); });
    expect(r.root.findAll((n) => (n.type as unknown) === 'TextInput')[0]!.props.value).toBe('32.5');
  });
});
