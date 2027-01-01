import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SessaoExercicioComSeries } from '../../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import type { ExecucaoExercicio } from '../../../domain/historico/repositories/HistoricoRepository';
import { criarPilhaDeVoltar, type PilhaDeVoltar, VoltarContext } from '../../shared/voltar';
import { KG_VALUES } from '../cargaValues';
import { SessaoProgressaoContext } from '../components/SessaoProgressaoContext';
import type { SessaoAtivaControllerState } from '../hooks/useSessaoAtivaController';

import { SessaoAtivaScreen } from './SessaoAtivaScreen';

/** Sair do exercício e reabrir, com as telas de série reais: o formulário continua de onde a pessoa parou. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
const estado = vi.hoisted(() => ({ ouvintes: [] as (() => boolean)[] }));

vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), TextInput: host('TextInput'), ScrollView: host('ScrollView'),
  KeyboardAvoidingView: host('KeyboardAvoidingView'), Pressable: host('Pressable'),
  Platform: { OS: 'android' }, StyleSheet: { create: (s: unknown) => s },
  BackHandler: {
    addEventListener: (_e: string, ouvinte: () => boolean) => {
      estado.ouvintes.push(ouvinte);
      return { remove: () => { estado.ouvintes = estado.ouvintes.filter((o) => o !== ouvinte); } };
    },
  },
}));
vi.mock('../components/PickerCarousel', () => ({ PickerCarousel: host('PickerCarousel') }));
vi.mock('../components/RestTimerBanner', () => ({ RestTimerBanner: () => null }));
vi.mock('../components/AddExercicioSection', () => ({ AddExercicioSection: () => null }));
vi.mock('../components/ExercicioCard', () => ({ ExercicioCard: host('ExercicioCard') }));
vi.mock('../components/SubstituirExercicioModal', () => ({ SubstituirExercicioModal: () => null }));
vi.mock('../components/AvisoSeriesApagadas', () => ({ AvisoSeriesApagadas: () => null }));
vi.mock('../components/SeriesRegistradasList', () => ({ SeriesRegistradasList: () => null }));
vi.mock('../components/UltimaSessaoCard', () => ({ UltimaSessaoCard: () => null }));
vi.mock('../../exercises/components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: () => null }));
vi.mock('../../exercises/exerciseMetadataLabels', () => ({ metadataLabel: (_t: string, v: string) => v }));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: () => null }));
vi.mock('../../shared/exerciseMedia', () => ({
  resolveThumbSource: () => null, resolveThumbSourceOrPlaceholder: () => ({ uri: 'x' }),
}));
vi.mock('../../shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(colors), useTheme: () => colors };
});
vi.mock('../../shared/i18n', () => ({ useT: () => (key: string) => key, useLocale: () => 'pt-BR' }));

const serie = (over: Record<string, unknown> = {}) => ({
  id: 'sr', sessaoExercicioId: 'se1', tipoSerie: 'valida', ordem: 1, cargaKg: 40, repeticoes: 10, observacao: null,
  duracaoSegundos: null, distanciaMetros: null, intensidade: null, ...over,
});
/** Sem carga nem descanso prescritos: o caso que reabria em 0 kg e descanso "Sem". */
const exercicio = (id: string, series: unknown[] = [], over: Record<string, unknown> = {}) => ({
  sessaoExercicio: {
    id, sessaoTreinoId: 's1', exercicioId: `ex-${id}`, ordem: 0, nomeSnapshot: id, grupoMuscularSnapshot: 'peito',
    categoriaSnapshot: 'composto', equipamentoSnapshot: null, musculoAlvoSnapshot: [], movementPatternSnapshot: null,
    realizado: false, seriesRecomendadas: null, execucoesRecomendadas: null, cargaPadrao: null, tempoDescansoSegundos: null,
    metodo: 'normal', grupoId: null, trackingTypeSnapshot: 'reps_load', duracaoRecomendadaSegundos: null,
    distanciaRecomendadaMetros: null, intensidadeRecomendada: null, substituidoPorExercicioId: null,
    substituicaoMotivo: null, nomeOriginalSnapshot: null, ...over,
  },
  series, mediaOnline: null, mediaLocal: null,
}) as unknown as SessaoExercicioComSeries;

const props = (exercicios: SessaoExercicioComSeries[], over: Partial<SessaoAtivaControllerState> = {}) => ({
  detalhe: { sessao: { id: 's1', treinoNomeSnapshot: 'A', dataHoraInicio: '2026-05-21T10:00:00.000Z' }, exercicios },
  sugestoes: {}, availableExercises: [], showAddExercise: false, errorMessage: null, isFinalizing: false, isCanceling: false,
  temSerieValida: false, candidatosSubstituicao: [], sessaoExercicioSubstituindo: null, exclusoesPendentes: [],
  onRegistrarSerie: vi.fn(async () => {}), onRegistrarSeriesEmLote: vi.fn(async () => {}), onToggleShowAddExercise: vi.fn(),
  ...over,
}) as unknown as SessaoAtivaControllerState;

let r: ReactTestRenderer;
let pilha: PilhaDeVoltar;
let historico: Map<string, ExecucaoExercicio[]> | null;
const arvore = (p: SessaoAtivaControllerState) => createElement(VoltarContext.Provider, { value: pilha },
  createElement(SessaoProgressaoContext.Provider, { value: historico }, createElement(SessaoAtivaScreen, p)));
const montar = async (p: SessaoAtivaControllerState) => { await act(async () => { r = TestRenderer.create(arvore(p)); }); };
const todos = (tipo: string) => r.root.findAll((n) => n.type === (tipo as never));
const temTexto = (no: { findAll: ReactTestRenderer['root']['findAll'] }, texto: string) =>
  no.findAll((n) => n.type === ('Text' as never) && n.props.children === texto).length > 0;
const tocar = async (texto: string, indice = 0) => {
  const alvo = todos('Pressable').filter((p) => temTexto(p, texto))[indice];
  await act(async () => { await alvo.props.onPress(); });
};
const abrir = async (indice = 0) => { await act(async () => { todos('ExercicioCard')[indice].props.onPress(); }); };
const abrirGrupo = async () => { await act(async () => { todos('Pressable')[0].props.onPress(); }); };
const voltar = async () => { await act(async () => { estado.ouvintes.at(-1)!(); }); };
/** Posições [carga, reps, carga, reps…] dos seletores de rolar, já em valor. */
const seletores = () => todos('PickerCarousel').map((p) =>
  (p.props.count === KG_VALUES.length ? KG_VALUES[p.props.selectedIndex] : p.props.selectedIndex + 1));
const descansoAtivo = () => todos('Pressable')
  .filter((p) => Array.isArray(p.props.style) && p.props.style[1]?.backgroundColor !== undefined && p.props.style[0]?.borderRadius !== undefined)
  .flatMap((p) => p.findAll((n) => n.type === ('Text' as never)).map((n) => n.props.children));

beforeEach(() => {
  estado.ouvintes = [];
  pilha = criarPilhaDeVoltar();
  historico = null;
});

describe('reabrir um exercício da sessão', () => {
  it('abre com a carga e as repetições da última série desta sessão', async () => {
    await montar(props([exercicio('se1', [serie({ id: 'a', cargaKg: 30, repeticoes: 12 }), serie({ id: 'b', cargaKg: 40, repeticoes: 10 })])]));
    await abrir();
    expect(seletores()).toEqual([40, 10]);
  });

  it('a última série vale mais que a prescrição e que o histórico de outras sessões', async () => {
    historico = new Map([['se1', [{ sessaoTreinoId: 'x', dataExecucao: '2026-05-01', nomeSnapshot: 'se1', series: [serie({ cargaKg: 80, repeticoes: 5 }), serie({ cargaKg: 80, repeticoes: 5 })] }] as never]]);
    await montar(props([exercicio('se1', [serie({ cargaKg: 40, repeticoes: 10 })], { cargaPadrao: 60, execucoesRecomendadas: 8 })]));
    await abrir();
    expect(seletores()).toEqual([40, 10]);
  });

  it('sem série registrada, continua na prescrição', async () => {
    await montar(props([exercicio('se1', [], { cargaPadrao: 60, execucoesRecomendadas: 8 })]));
    await abrir();
    expect(seletores()).toEqual([60, 8]);
  });

  it('carga que não existe no seletor abre digitada, exata, sem subir o teclado', async () => {
    await montar(props([exercicio('se1', [serie({ cargaKg: 41.3, repeticoes: 10 })])]));
    await abrir();
    const campo = todos('TextInput').find((n) => n.props.keyboardType === 'decimal-pad')!;
    expect(campo.props.value).toBe('41.3');
    expect(campo.props.autoFocus).toBe(false);
  });

  it('"próximo exercício" também usa a última série dele', async () => {
    const primeiro = exercicio('se1', [], { realizado: true });
    await montar(props([primeiro, exercicio('se2', [serie({ cargaKg: 25, repeticoes: 15 })])]));
    await abrir();
    await tocar('sessao.common.proximoExercicio');
    expect(seletores()).toEqual([25, 15]);
  });

  it('exercício por tempo reabre com a duração registrada', async () => {
    await montar(props([exercicio('se1', [serie({ cargaKg: null, repeticoes: null, duracaoSegundos: 45 })], { trackingTypeSnapshot: 'hold' })]));
    await abrir();
    expect(todos('TextInput')[0].props.value).toBe('45');
  });

  it('o descanso escolhido volta ao reabrir, e não vaza para outro exercício', async () => {
    await montar(props([exercicio('se1'), exercicio('se2')]));
    await abrir();
    await tocar('90s');
    await voltar();
    await abrir(1);
    expect(descansoAtivo()).toContain('sessao.detalhe.descansoOff');
    await voltar();
    await abrir();
    expect(descansoAtivo()).toContain('90s');
  });

  it('escolher "Sem" descanso também é lembrado, mesmo com descanso prescrito', async () => {
    await montar(props([exercicio('se1', [], { tempoDescansoSegundos: 60 })]));
    await abrir();
    expect(descansoAtivo()).toContain('1min');
    await tocar('sessao.detalhe.descansoOff');
    await voltar();
    await abrir();
    expect(descansoAtivo()).not.toContain('1min');
  });

  it('bi-set: cada exercício abre na própria última série, com o descanso escolhido', async () => {
    const grupo = { grupoId: 'g1' };
    await montar(props([
      exercicio('se1', [serie({ cargaKg: 40, repeticoes: 10 })], grupo),
      exercicio('se2', [serie({ cargaKg: 12, repeticoes: 15 })], grupo),
    ]));
    await abrirGrupo();
    expect(seletores()).toEqual([40, 10, 12, 15]);
    await tocar('2min');
    await voltar();
    await abrirGrupo();
    expect(descansoAtivo()).toContain('2min');
  });

  it('de um bi-set para o seguinte, não carrega os valores do anterior', async () => {
    await montar(props([
      exercicio('a1', [serie({ cargaKg: 40, repeticoes: 10 })], { grupoId: 'g1', realizado: true }),
      exercicio('a2', [serie({ cargaKg: 12, repeticoes: 15 })], { grupoId: 'g1', realizado: true }),
      exercicio('b1', [serie({ cargaKg: 70, repeticoes: 6 })], { grupoId: 'g2' }),
      exercicio('b2', [serie({ cargaKg: 20, repeticoes: 9 })], { grupoId: 'g2' }),
    ]));
    await abrirGrupo();
    await tocar('sessao.common.proximoExercicio');
    expect(seletores()).toEqual([70, 6, 20, 9]);
  });
});

describe('digitar carga e repetições', () => {
  const abrirDigitando = async (grupo: boolean) => {
    const over = grupo ? { grupoId: 'g1' } : {};
    await montar(props(grupo ? [exercicio('se1', [], over), exercicio('se2', [], over)] : [exercicio('se1')]));
    await (grupo ? abrirGrupo() : abrir());
    await tocar('sessao.common.digitar');
    await tocar('sessao.common.digitar');
  };
  const campo = (teclado: string) => todos('TextInput').find((n) => n.props.keyboardType === teclado)!;
  const mudarPara = async (teclado: string, ...textos: string[]) => {
    for (const texto of textos) await act(async () => { campo(teclado).props.onChangeText(texto); });
  };

  it.each([['exercício', false], ['bi-set', true]])('%s: focar seleciona o valor e "040" vira "40"', async (_nome, grupo) => {
    await abrirDigitando(grupo);
    for (const teclado of ['decimal-pad', 'number-pad']) {
      expect(campo(teclado).props.selectTextOnFocus).toBe(true);
      await mudarPara(teclado, '0', '04');
      expect(campo(teclado).props.value).toBe('4');
      await mudarPara(teclado, '40');
      expect(campo(teclado).props.value).toBe('40');
    }
    for (const decimal of ['0', '0,5', '0.5', '102,5', '']) {
      await mudarPara('decimal-pad', decimal);
      expect(campo('decimal-pad').props.value).toBe(decimal);
    }
  });

  it.each([['exercício', false], ['bi-set', true]])('%s: trocar só o primeiro algarismo não perde os zeros do meio', async (_nome, grupo) => {
    await abrirDigitando(grupo);
    for (const [antes, semOPrimeiro, depois] of [['105', '05', '205'], ['100', '00', '200']]) {
      await mudarPara('decimal-pad', antes, semOPrimeiro);
      expect(campo('decimal-pad').props.value).toBe(semOPrimeiro);
      await mudarPara('decimal-pad', depois);
      expect(campo('decimal-pad').props.value).toBe(depois);
    }
  });

  it.each([['hold', 1], ['cardio', 4], ['reps_only', 1]])('%s: todos os campos selecionam o valor ao focar', async (trackingTypeSnapshot, quantos) => {
    await montar(props([exercicio('se1', [], { trackingTypeSnapshot })]));
    await abrir();
    const numericos = todos('TextInput').filter((n) => n.props.keyboardType !== undefined);
    expect(numericos).toHaveLength(quantos);
    for (const n of numericos) expect(n.props.selectTextOnFocus).toBe(true);
    await act(async () => { numericos[0].props.onChangeText('0'); });
    await act(async () => { todos('TextInput')[0].props.onChangeText('06'); });
    expect(todos('TextInput')[0].props.value).toBe('6');
  });

  it('ao tocar em "digitar", o campo de carga recebe o foco', async () => {
    await montar(props([exercicio('se1')]));
    await abrir();
    await tocar('sessao.common.digitar');
    expect(campo('decimal-pad').props.autoFocus).toBe(true);
  });
});

describe('voltar do Android na sessão', () => {
  it('na tela de série volta à lista de exercícios', async () => {
    await montar(props([exercicio('se1')]));
    await abrir();
    expect(todos('ExercicioCard')).toHaveLength(0);
    await voltar();
    expect(todos('ExercicioCard')).toHaveLength(1);
    expect(estado.ouvintes).toHaveLength(0);
  });

  it('com o descanso personalizado aberto, fecha só ele; depois sai da tela', async () => {
    await montar(props([exercicio('se1')]));
    await abrir();
    const campos = todos('TextInput').length;
    await tocar('sessao.detalhe.descansoCustomChip');
    expect(todos('TextInput')).toHaveLength(campos + 1);

    await voltar();
    expect(todos('TextInput')).toHaveLength(campos);
    expect(todos('ExercicioCard')).toHaveLength(0);
    await voltar();
    expect(todos('ExercicioCard')).toHaveLength(1);
  });

  it('bi-set: com o "+ degrau" aberto, fecha só ele; depois sai da tela', async () => {
    await montar(props([exercicio('se1', [serie()], { grupoId: 'g1' }), exercicio('se2', [serie()], { grupoId: 'g1' })]));
    await abrirGrupo();
    const campos = todos('TextInput').length;
    await tocar('sessao.degrau.adicionar');
    expect(todos('TextInput').length).toBeGreaterThan(campos);

    await voltar();
    expect(todos('TextInput')).toHaveLength(campos);
    await voltar();
    expect(todos('TextInput')).toHaveLength(0);
  });

  it('"adicionar exercício" aberto na lista não rouba o voltar da tela de série', async () => {
    const p = props([exercicio('se1')], { showAddExercise: true });
    await montar(p);
    await abrir();
    await voltar();
    expect(p.onToggleShowAddExercise).not.toHaveBeenCalled();
    expect(todos('ExercicioCard')).toHaveLength(1);
  });

  it('fecha "adicionar exercício" aberto; fechado, não segura o voltar', async () => {
    const fechado = props([exercicio('se1')]);
    await montar(fechado);
    expect(pilha.fecharTopo()).toBe(false);

    const aberto = props([exercicio('se1')], { showAddExercise: true });
    await act(async () => { r.update(arvore(aberto)); });
    expect(pilha.fecharTopo()).toBe(true);
    expect(aberto.onToggleShowAddExercise).toHaveBeenCalledTimes(1);
  });
});
