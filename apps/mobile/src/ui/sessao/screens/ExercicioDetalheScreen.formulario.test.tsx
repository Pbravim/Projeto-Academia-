import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { SerieComSegmentos } from '../../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import type { ExecucaoExercicio } from '../../../domain/historico/repositories/HistoricoRepository';
import { KG_VALUES } from '../cargaValues';
import { SessaoProgressaoContext } from '../components/SessaoProgressaoContext';

import { ExercicioDetalheScreen } from './ExercicioDetalheScreen';

/** #315, fatia 3: o estado do formulário de série vive em `useFormularioDaSerie`. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), TextInput: host('TextInput'), ScrollView: host('ScrollView'),
  KeyboardAvoidingView: host('KeyboardAvoidingView'), Pressable: host('Pressable'),
  StyleSheet: { create: (s: unknown) => s }, Platform: { OS: 'ios' },
}));
vi.mock('../components/PickerCarousel', () => ({ PickerCarousel: host('PickerCarousel') }));
vi.mock('../components/RestTimerBanner', () => ({ RestTimerBanner: host('RestTimerBanner') }));
vi.mock('../components/UltimaSessaoCard', () => ({ UltimaSessaoCard: () => null }));
vi.mock('../components/SeriesRegistradasList', () => ({ SeriesRegistradasList: () => null }));
vi.mock('../../exercises/components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: () => null }));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: () => null }));
vi.mock('../../shared/hooks/useAndroidBack', () => ({ useAndroidBack: vi.fn() }));
vi.mock('../../shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(colors), useTheme: () => colors };
});
vi.mock('../../shared/i18n', () => ({ useT: () => (key: string) => key, useLocale: () => 'pt-BR' }));

const ROTULO_OPCIONAL = 'sessao.common.cargaOpcionalLabel';

const serie = (over: Record<string, unknown> = {}) => ({
  id: 'a', sessaoExercicioId: 'se1', tipoSerie: 'valida', ordem: 1, cargaKg: 40, repeticoes: 10, observacao: null,
  duracaoSegundos: null, distanciaMetros: null, intensidade: null, ...over,
}) as unknown as SerieComSegmentos;

const exercicio = (over: Record<string, unknown> = {}) => ({
  id: 'se1', sessaoTreinoId: 's1', exercicioId: 'ex1', nomeSnapshot: 'Supino', grupoMuscularSnapshot: 'peito',
  equipamentoSnapshot: null, nomeOriginalSnapshot: null, realizado: false, seriesRecomendadas: 3,
  execucoesRecomendadas: null, cargaPadrao: null, tempoDescansoSegundos: null, metodo: 'normal', grupoId: null,
  trackingTypeSnapshot: 'reps_load', duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null,
  intensidadeRecomendada: null, ...over,
});
const punho = (over: Record<string, unknown> = {}) =>
  exercicio({ exercicioId: 'seed-ex-285', trackingTypeSnapshot: 'reps_only', execucoesRecomendadas: 12, ...over });

const historico = (id: string, cargaKg: number, repeticoes: number) => new Map([[id, [{
  sessaoTreinoId: 'x', dataExecucao: '2026-05-01', nomeSnapshot: id, series: [serie({ id: 'h', cargaKg, repeticoes })],
}]]]) as unknown as Map<string, ExecucaoExercicio[]>;

interface Cena {
  sessaoExercicio: ReturnType<typeof exercicio>;
  series?: SerieComSegmentos[];
  historico?: Map<string, ExecucaoExercicio[]> | null;
}

async function montar(inicial: Cena, onRegistrarSerie = vi.fn().mockResolvedValue(undefined)) {
  const fn = () => vi.fn().mockResolvedValue(undefined);
  const fixas = {
    sugestao: null, isLastExercicio: false, mediaOnline: null, mediaLocal: null, onRegistrarSerie,
    onRegistrarSeriesEmLote: fn(), onDeleteSerie: fn(), onUpdateSerie: fn(), onToggleRealizado: fn(),
    onAbrirSubstituicao: fn(), onAtualizarMetodo: fn(), onRegistrarSegmento: fn(), onRemoverSegmento: fn(),
    onProximoExercicio: vi.fn(), onFinalizarSessao: vi.fn(), onBack: vi.fn(),
  };
  const arvore = (cena: Cena) => createElement(SessaoProgressaoContext.Provider, { value: cena.historico ?? null },
    createElement(ExercicioDetalheScreen, { ...fixas, sessaoExercicio: cena.sessaoExercicio as never, series: cena.series ?? [] }));
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(arvore(inicial)); });
  const todos = (tipo: string) => r.root.findAll((n) => n.type === (tipo as never));
  return {
    onRegistrarSerie,
    trocar: async (cena: Cena) => { await act(async () => { r.update(arvore(cena)); }); },
    seletores: () => todos('PickerCarousel').map((p) =>
      (p.props.count === KG_VALUES.length ? KG_VALUES[p.props.selectedIndex] : p.props.selectedIndex + 1)),
    rolar: async (qual: 0 | 1, indice: number) => { await act(async () => { todos('PickerCarousel')[qual].props.onChangeIndex(indice); }); },
    campos: () => todos('TextInput').filter((n) => n.props.keyboardType === 'decimal-pad' || n.props.keyboardType === 'number-pad'),
    opcional: () => todos('TextInput').find((n) => n.props.accessibilityLabel === ROTULO_OPCIONAL)!,
    digitar: async (campo: { props: Record<string, unknown> }, texto: string) => {
      await act(async () => { (campo.props.onChangeText as (t: string) => void)(texto); });
    },
    registrar: async () => {
      const botao = todos('Pressable').find((p) => p.findAll((n) => n.type === ('Text' as never)
        && n.props.children === 'sessao.detalhe.registrarSerieBtn').length > 0)!;
      await act(async () => { await botao.props.onPress(); });
    },
  };
}

describe('ExercicioDetalheScreen — estado do formulário', () => {
  it('trocar de exercício reinicia valores e marcas de mexido', async () => {
    const tela = await montar({ sessaoExercicio: exercicio() });
    await tela.rolar(0, 10);
    await tela.rolar(1, 4);

    const outro = { sessaoExercicio: exercicio({ id: 'se2', cargaPadrao: null }) };
    await tela.trocar(outro);
    expect(tela.seletores()).toEqual([0, 8]);

    await tela.trocar({ ...outro, historico: historico('se2', 30, 6) });
    expect(tela.seletores()).toEqual([30, 6]);
  });

  it('o histórico que chega depois preenche só o que não foi mexido', async () => {
    const tela = await montar({ sessaoExercicio: exercicio() });
    await tela.rolar(1, 4);

    await tela.trocar({ sessaoExercicio: exercicio(), historico: historico('se1', 30, 6) });

    expect(tela.seletores()).toEqual([30, 5]);
  });

  it('carga prescrita fora do seletor abre digitada, exata e sem teclado, e é a gravada', async () => {
    const tela = await montar({ sessaoExercicio: exercicio({ cargaPadrao: 41.3, execucoesRecomendadas: 8 }) });

    const carga = tela.campos()[0];
    expect(carga.props.value).toBe('41.3');
    expect(carga.props.autoFocus).toBe(false);
    await tela.registrar();
    expect(tela.onRegistrarSerie).toHaveBeenCalledWith(expect.objectContaining({ cargaKg: 41.3, repeticoes: 8 }));
  });

  it('carga opcional digitada sobrevive à falha de gravação, inclusive se a lista mudar depois', async () => {
    const falha = vi.fn().mockResolvedValue({ erro: 'não gravou' });
    const tela = await montar({ sessaoExercicio: punho(), series: [serie({ cargaKg: 1 })] }, falha);
    await tela.digitar(tela.opcional(), '2,5');

    await tela.registrar();
    await tela.trocar({ sessaoExercicio: punho(), series: [serie({ cargaKg: 1 }), serie({ id: 'b', cargaKg: 1 })] });

    expect(tela.opcional().props.value).toBe('2,5');
  });

  it('carga opcional digitada sobrevive a apagar uma série e desfazer', async () => {
    const duas = [serie({ cargaKg: 1 }), serie({ id: 'b', cargaKg: 1 })];
    const tela = await montar({ sessaoExercicio: punho(), series: duas });
    await tela.digitar(tela.opcional(), '3');

    await tela.trocar({ sessaoExercicio: punho(), series: duas.slice(0, 1) });
    await tela.trocar({ sessaoExercicio: punho(), series: duas });

    expect(tela.opcional().props.value).toBe('3');
  });

  it('depois de registrar, os valores ficam para a próxima série', async () => {
    const tela = await montar({ sessaoExercicio: exercicio() });
    await tela.rolar(0, 10);
    await tela.rolar(1, 4);
    const antes = tela.seletores();

    await tela.registrar();
    await tela.trocar({ sessaoExercicio: exercicio(), series: [serie()], historico: historico('se1', 80, 3) });

    expect(tela.seletores()).toEqual(antes);
  });
});
