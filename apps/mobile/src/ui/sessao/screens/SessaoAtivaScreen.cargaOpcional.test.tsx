import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SessaoExercicioComSeries } from '../../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import type { ExecucaoExercicio } from '../../../domain/historico/repositories/HistoricoRepository';
import { KG_VALUES, kgToIndex } from '../cargaValues';
import { SessaoProgressaoContext } from '../components/SessaoProgressaoContext';
import type { SessaoAtivaControllerState } from '../hooks/useSessaoAtivaController';

import { SessaoAtivaScreen } from './SessaoAtivaScreen';

/** #292: carga opcional durante o treino, com as telas de exercício e de bi-set reais e os textos em português. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);

vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), TextInput: host('TextInput'), ScrollView: host('ScrollView'),
  KeyboardAvoidingView: host('KeyboardAvoidingView'), Pressable: host('Pressable'),
  Platform: { OS: 'android' }, StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../components/PickerCarousel', () => ({ PickerCarousel: host('PickerCarousel') }));
vi.mock('../components/RestTimerBanner', () => ({ RestTimerBanner: () => null }));
vi.mock('../components/AddExercicioSection', () => ({ AddExercicioSection: () => null }));
vi.mock('../components/ExercicioCard', () => ({ ExercicioCard: host('ExercicioCard') }));
vi.mock('../components/SubstituirExercicioModal', () => ({ SubstituirExercicioModal: () => null }));
vi.mock('../components/AvisoSeriesApagadas', () => ({ AvisoSeriesApagadas: () => null }));
vi.mock('../components/SeriesRegistradasList', () => ({ SeriesRegistradasList: () => null }));
vi.mock('../../exercises/components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: () => null }));
vi.mock('../../exercises/exerciseMetadataLabels', () => ({ metadataLabel: (_t: string, v: string) => v }));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: host('ConfirmDialog') }));
vi.mock('../../shared/components/JanelaDoApp', () => ({ JanelaDoApp: () => null }));
vi.mock('../../shared/hooks/useAndroidBack', () => ({ useAndroidBack: vi.fn() }));
vi.mock('../../shared/exerciseMedia', () => ({
  resolveThumbSource: () => null, resolveThumbSourceOrPlaceholder: () => ({ uri: 'x' }),
}));
vi.mock('../../shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(colors), useTheme: () => colors };
});
vi.mock('../../shared/i18n', async () => {
  const { translate } = await import('../../shared/i18n/core');
  return { useT: () => (key: string, opts?: Record<string, unknown>) => translate('pt-BR', key, opts), useLocale: () => 'pt-BR' };
});

const ROTULO = 'Carga (kg), opcional';
const ERRO = 'Carga inválida. Use um número como 80 ou 102,5.';
const AVISO = 'A carga fica registrada só no seu histórico. Ela não é enviada ao seu personal.';
const PUNHO = 'seed-ex-284';

const serie = (over: Record<string, unknown> = {}) => ({
  id: 'hoje', sessaoExercicioId: 'se1', tipoSerie: 'valida', ordem: 1, cargaKg: null, repeticoes: 12, observacao: null,
  duracaoSegundos: null, distanciaMetros: null, intensidade: null, ...over,
});
const exercicio = (id: string, over: Record<string, unknown> = {}, series: unknown[] = []) => ({
  sessaoExercicio: {
    id, sessaoTreinoId: 's1', exercicioId: PUNHO, ordem: 0, nomeSnapshot: id, grupoMuscularSnapshot: 'Reabilitacao',
    categoriaSnapshot: 'Rehabilitation', equipamentoSnapshot: null, musculoAlvoSnapshot: [], movementPatternSnapshot: null,
    realizado: false, seriesRecomendadas: 2, execucoesRecomendadas: 12, cargaPadrao: null, tempoDescansoSegundos: null,
    metodo: 'normal', grupoId: null, trackingTypeSnapshot: 'reps_only', duracaoRecomendadaSegundos: null,
    distanciaRecomendadaMetros: null, intensidadeRecomendada: null, substituidoPorExercicioId: null,
    substituicaoMotivo: null, nomeOriginalSnapshot: null, ...over,
  },
  series, mediaOnline: null, mediaLocal: null,
}) as unknown as SessaoExercicioComSeries;

/** Última sessão com uma série por carga; `null` = feita sem carga. */
const ultimaSessao = (...cargas: (number | null)[]): ExecucaoExercicio[] => [{
  sessaoTreinoId: 'antes', dataExecucao: '2026-12-24T12:00:00Z', nomeSnapshot: 'Punho',
  series: cargas.flatMap((cargaKg, i) => (cargaKg === null ? []
    : [{ id: `h${i}`, ordem: i + 1, cargaKg, repeticoes: 12, tipoSerie: 'valida' as const, observacao: null }])),
  seriesSoExibicao: cargas.flatMap((cargaKg, i) => (cargaKg !== null ? []
    : [{ id: `h${i}`, ordem: i + 1, cargaKg, repeticoes: 12, duracaoSegundos: null, tipoSerie: 'valida' as const, observacao: null }])),
}];

let r: ReactTestRenderer;
let historico: Map<string, ExecucaoExercicio[]> | null;
let p: SessaoAtivaControllerState;

const arvore = () => createElement(SessaoProgressaoContext.Provider, { value: historico }, createElement(SessaoAtivaScreen, p));
const comExercicios = (exercicios: SessaoExercicioComSeries[]) => {
  p = {
    detalhe: { sessao: { id: 's1', treinoNomeSnapshot: 'A', dataHoraInicio: '2026-12-31T10:00:00.000Z' }, exercicios },
    sugestoes: {}, availableExercises: [], showAddExercise: false, errorMessage: null, isFinalizing: false, isCanceling: false,
    temSerieValida: false, candidatosSubstituicao: [], sessaoExercicioSubstituindo: null, exclusoesPendentes: [],
    onRegistrarSerie: vi.fn(async () => {}), onRegistrarSeriesEmLote: vi.fn(async () => {}),
    onToggleRealizado: vi.fn(async () => {}), onToggleRealizadoGrupo: vi.fn(async () => {}), onToggleShowAddExercise: vi.fn(),
  } as unknown as SessaoAtivaControllerState;
};
const todos = (tipo: string) => r.root.findAll((n) => n.type === (tipo as never));
const textos = () => todos('Text').map((n) => [n.props.children].flat(3).join(''));
const abrir = async (exercicios: SessaoExercicioComSeries[]) => {
  comExercicios(exercicios);
  await act(async () => { r = TestRenderer.create(arvore()); });
  const cartoes = todos('ExercicioCard');
  await act(async () => { (cartoes[0] ?? todos('Pressable')[0]).props.onPress(); });
};
const tocar = async (texto: string) => {
  const alvo = todos('Pressable').find((n) => n.findAll((f) => f.type === ('Text' as never)
    && [f.props.children].flat(3).join('').includes(texto)).length > 0)!;
  await act(async () => { await alvo.props.onPress(); });
};
const campo = () => todos('TextInput').find((n) => n.props.accessibilityLabel === ROTULO)!;
const digitar = async (texto: string) => { await act(async () => { campo().props.onChangeText(texto); }); };
const dialogo = () => todos('ConfirmDialog')[0];
const confirmar = async () => { await act(async () => { dialogo().props.onConfirm(); }); };

beforeEach(() => { historico = null; });

describe('última carga no campo opcional', () => {
  it.each([['sessão livre', 'se1'], ['ficha do personal', `s1:${PUNHO}`]])('%s: abre com a última carga e mostra a última sessão', async (_nome, id) => {
    historico = new Map([[id, ultimaSessao(2.5, null)]]);
    await abrir([exercicio(id)]);

    expect(campo().props.value).toBe('2,5');
    expect(textos()).toEqual(expect.arrayContaining(['Última sessão · 24/12', '2,5 kg × 12', '12 reps · sem carga']));
    expect(textos().join(' ')).not.toMatch(/\+2,5|a superar/);
  });

  it('última vez sem carga: abre vazio, mesmo com carga padrão guardada no treino', async () => {
    historico = new Map([['se1', ultimaSessao(null)]]);
    await abrir([exercicio('se1', { cargaPadrao: 3 })]);

    expect(campo().props.value).toBe('');
  });

  it('a última vez vale mais que a carga padrão, que só entra sem sessão anterior', async () => {
    historico = new Map([['se1', ultimaSessao(2)]]);
    await abrir([exercicio('se1', { cargaPadrao: 3 })]);
    expect(campo().props.value).toBe('2');

    historico = new Map([['se1', []]]);
    await abrir([exercicio('se1', { cargaPadrao: 3 })]);
    expect(campo().props.value).toBe('3');
  });

  it('histórico que chega depois não troca o que a pessoa digitou ou apagou', async () => {
    await abrir([exercicio('se1')]);
    await digitar('4');
    await digitar('');
    historico = new Map([['se1', ultimaSessao(2.5)]]);
    await act(async () => { r.update(arvore()); });

    expect(campo().props.value).toBe('');
  });

  it('reabre com a carga da série de hoje, com vírgula', async () => {
    historico = new Map([['se1', ultimaSessao(1)]]);
    await abrir([exercicio('se1', {}, [serie({ cargaKg: 7.5 })])]);

    expect(campo().props.value).toBe('7,5');
  });
});

describe('de uma série para a outra', () => {
  /** Registra pela tela e devolve a sessão como o controller faz: série nova e carga padrão que só sobe. */
  const registrar = async () => {
    await tocar('Registrar série');
    const { cargaKg = null } = vi.mocked(p.onRegistrarSerie).mock.lastCall![0];
    const { sessaoExercicio: se, series } = p.detalhe!.exercicios[0];
    const cargaPadrao = cargaKg !== null && cargaKg > (se.cargaPadrao ?? 0) ? cargaKg : se.cargaPadrao;
    comExercicios([exercicio('se1', { ...se, cargaPadrao }, [...series, serie({ id: `n${series.length}`, ordem: series.length + 1, cargaKg })])]);
    await act(async () => { r.update(arvore()); });
  };
  const valores = async (quantas: number) => {
    const vistos = [campo().props.value];
    while (vistos.length < quantas) { await registrar(); vistos.push(campo().props.value); }
    return vistos;
  };

  it.each<[string, (number | null)[], number | null, string[]]>([
    ['A: sem carga, 5, com carga padrão 5', [null, 5], 5, ['', '5', '5']],
    ['B: 2,5 e 5', [2.5, 5], null, ['2,5', '5', '5']],
    ['B2: 2,5, sem carga, 5', [2.5, null, 5], null, ['2,5', '', '5']],
  ])('%s: o campo segue a mesma posição da última sessão', async (_caso, cargas, cargaPadrao, esperado) => {
    historico = new Map([['se1', ultimaSessao(...cargas)]]);
    await abrir([exercicio('se1', { cargaPadrao, seriesRecomendadas: 3 })]);

    expect(await valores(3)).toEqual(esperado);
  });

  it('a carga que a pessoa escolheu hoje segue nas próximas séries, e reabrir dá o mesmo valor', async () => {
    historico = new Map([['se1', ultimaSessao(2.5, 5)]]);
    await abrir([exercicio('se1')]);
    await digitar('1');
    await registrar();
    expect(campo().props.value).toBe('1');

    await abrir(p.detalhe!.exercicios);
    expect(campo().props.value).toBe('1');
  });

  it.each<[string, (number | null)[], string, string[]]>([
    ['tirou a carga', [2.5, null, 5], '', ['', '', '']],
    ['baixou a carga', [5, 3, 5], '3', ['3', '3', '3']],
    ['subiu a carga', [2.5, 5, 2.5], '4', ['4', '4', '4']],
  ])('%s na primeira série: a da última sessão não volta nas seguintes', async (_caso, cargas, digitada, esperado) => {
    historico = new Map([['se1', ultimaSessao(...cargas)]]);
    await abrir([exercicio('se1', { seriesRecomendadas: 3 })]);
    await digitar(digitada);

    expect(await valores(3)).toEqual(esperado);
  });

  it('apagar uma série já registrada mantém o que foi digitado para a atual', async () => {
    historico = new Map([['se1', ultimaSessao(2.5, 5)]]);
    await abrir([exercicio('se1')]);
    await registrar();
    await registrar();
    await digitar('4');
    comExercicios([exercicio('se1', {}, [serie({ cargaKg: 2.5 })])]);
    await act(async () => { r.update(arvore()); });
    expect(campo().props.value).toBe('4');

    await registrar();
    expect(p.detalhe!.exercicios[0].series.map((s) => s.cargaKg)).toEqual([2.5, 4]);
  });

  it('se o registro falha, o que foi digitado continua no campo', async () => {
    historico = new Map([['se1', ultimaSessao(2.5)]]);
    await abrir([exercicio('se1')]);
    await digitar('4');
    await tocar('Registrar série');
    await act(async () => { r.update(arvore()); });

    expect(campo().props.value).toBe('4');
  });
});

describe('concluir grava o que a confirmação diz', () => {
  const concluir = async () => {
    await tocar('Concluir exercício');
    const mensagem = dialogo().props.message as string;
    await confirmar();
    return { mensagem, lote: vi.mocked(p.onRegistrarSeriesEmLote).mock.calls[0][0] };
  };

  it('sem tocar em nada, cada série leva a carga da sua posição', async () => {
    historico = new Map([['se1', ultimaSessao(2.5, null)]]);
    await abrir([exercicio('se1')]);
    const { mensagem, lote } = await concluir();

    expect(mensagem).toContain('As séries que faltam (2) serão registradas com 2,5 kg × 12 | 12 reps · sem carga.');
    expect(lote.map((i) => [i.repeticoes, i.cargaKg])).toEqual([[12, 2.5], [12, undefined]]);
  });

  it('com a primeira série feita, parte da posição seguinte', async () => {
    historico = new Map([['se1', ultimaSessao(2.5, null, 5)]]);
    await abrir([exercicio('se1', { seriesRecomendadas: 3, cargaPadrao: 2.5 }, [serie({ cargaKg: 2.5 })])]);
    const { mensagem, lote } = await concluir();

    expect(mensagem).toContain('(2) serão registradas com 12 reps · sem carga | 5 kg × 12.');
    expect(lote.map((i) => i.cargaKg)).toEqual([undefined, 5]);
  });

  it('carga digitada vale para todas as que faltam, dita uma vez só', async () => {
    historico = new Map([['se1', ultimaSessao(2.5, null)]]);
    await abrir([exercicio('se1')]);
    await digitar('4');
    const { mensagem, lote } = await concluir();

    expect(mensagem).toContain('(2) serão registradas com 4 kg × 12.');
    expect(lote.map((i) => i.cargaKg)).toEqual([4, 4]);
  });

  it('sustentação: diz e grava a duração e a falta de carga', async () => {
    await abrir([exercicio('se1', { trackingTypeSnapshot: 'hold', exercicioId: 'seed-ex-257', duracaoRecomendadaSegundos: 40 })]);
    const { mensagem, lote } = await concluir();

    expect(mensagem).toContain('(2) serão registradas com 40s · sem carga.');
    expect(lote.map((i) => [i.duracaoSegundos, i.repeticoes, i.cargaKg])).toEqual([[40, undefined, undefined], [40, undefined, undefined]]);
  });

  it('sustentação: a duração digitada vale mais que a recomendada', async () => {
    await abrir([exercicio('se1', { trackingTypeSnapshot: 'hold', exercicioId: 'seed-ex-257', duracaoRecomendadaSegundos: 40 })]);
    const duracao = todos('TextInput').find((n) => n.props.value === '40')!;
    await act(async () => { duracao.props.onChangeText('25'); });
    const { mensagem, lote } = await concluir();

    expect(mensagem).toContain('(2) serão registradas com 25s · sem carga.');
    expect(lote.map((i) => i.duracaoSegundos)).toEqual([25, 25]);
  });

  it.each<[string, (number | null)[], string, string, (number | undefined)[]]>([
    ['tirou a carga', [2.5, null, 5], '', '(3) serão registradas com 12 reps · sem carga.', [undefined, undefined, undefined]],
    ['baixou a carga', [5, 3, 5], '3', '(3) serão registradas com 3 kg × 12.', [3, 3, 3]],
  ])('%s: diz e grava a escolha de hoje em todas', async (_caso, cargas, digitada, texto, gravadas) => {
    historico = new Map([['se1', ultimaSessao(...cargas)]]);
    await abrir([exercicio('se1', { seriesRecomendadas: 3 })]);
    await digitar(digitada);
    const { mensagem, lote } = await concluir();

    expect(mensagem).toContain(texto);
    expect(lote.map((i) => i.cargaKg)).toEqual(gravadas);
  });

  it('a confirmação mostra a carga exata que vai gravar', async () => {
    await abrir([exercicio('se1')]);
    await digitar('1,125');
    const { mensagem, lote } = await concluir();

    expect(mensagem).toContain('com 1,125 kg × 12.');
    expect(lote.map((i) => i.cargaKg)).toEqual([1.125, 1.125]);
  });

  it('confirmar duas vezes seguidas, ou de novo depois de gravar, grava um lote só', async () => {
    await abrir([exercicio('se1')]);
    await tocar('Concluir exercício');
    const { onConfirm } = dialogo().props;
    await act(async () => { onConfirm(); onConfirm(); });
    await act(async () => { onConfirm(); });

    expect(p.onRegistrarSeriesEmLote).toHaveBeenCalledTimes(1);
    expect(p.onToggleRealizado).toHaveBeenCalledTimes(1);
  });

  it('se o lote falha no meio: mostra o erro, não marca como feito, e tentar de novo grava só as que faltam', async () => {
    await abrir([exercicio('se1', { seriesRecomendadas: 3 })]);
    await digitar('4');
    vi.mocked(p.onRegistrarSeriesEmLote).mockResolvedValue(false);
    await concluir();
    expect(textos()).toContain('Não foi possível registrar as séries.');
    expect(p.onToggleRealizado).not.toHaveBeenCalled();

    comExercicios([exercicio('se1', { seriesRecomendadas: 3 }, [serie({ cargaKg: 4 })])]);
    await act(async () => { r.update(arvore()); });
    const { mensagem, lote } = await concluir();
    expect(mensagem).toContain('(2) serão registradas com 4 kg × 12.');
    expect(lote.map((i) => i.cargaKg)).toEqual([4, 4]);
    expect(p.onToggleRealizado).toHaveBeenCalledTimes(1);
    expect(textos()).not.toContain('Não foi possível registrar as séries.');
  });

  it('exercício só de peso corporal continua com a mensagem simples', async () => {
    await abrir([exercicio('se1', { exercicioId: 'seed-ex-269' })]);
    const { mensagem, lote } = await concluir();

    expect(mensagem).toBe('Marcar "se1" como concluído?');
    expect(lote).toHaveLength(2);
  });
});

describe('aviso de que o personal não recebe a carga', () => {
  it('aparece na ficha do personal, junto ao campo', async () => {
    await abrir([exercicio(`s1:${PUNHO}`)]);

    expect(textos()).toContain(AVISO);
  });

  it('não aparece em sessão livre nem em exercício da ficha sem carga opcional', async () => {
    await abrir([exercicio('se1')]);
    expect(textos()).not.toContain(AVISO);

    await abrir([exercicio('s1:supino', { exercicioId: 'supino', trackingTypeSnapshot: 'reps_load' })]);
    expect(textos()).not.toContain(AVISO);
  });
});

describe('concluir com carga inválida', () => {
  it('mostra o erro no campo, não abre a confirmação e não grava', async () => {
    await abrir([exercicio('se1')]);
    await digitar('-1');
    await tocar('Concluir exercício');

    expect(textos()).toContain(ERRO);
    expect(dialogo().props.visible).toBe(false);
    await confirmar();
    expect(p.onRegistrarSeriesEmLote).not.toHaveBeenCalled();
    expect(p.onToggleRealizado).not.toHaveBeenCalled();

    await digitar('1,5');
    expect(textos()).not.toContain(ERRO);
    await tocar('Concluir exercício');
    await confirmar();
    expect(p.onRegistrarSeriesEmLote).toHaveBeenCalledWith([expect.objectContaining({ cargaKg: 1.5 }), expect.objectContaining({ cargaKg: 1.5 })]);
    expect(p.onToggleRealizado).toHaveBeenCalledWith('se1');
  });

  it('com todas as séries feitas a carga do campo não é usada e não impede concluir', async () => {
    await abrir([exercicio('se1', { seriesRecomendadas: 1 }, [serie()])]);
    await digitar('abc');
    await tocar('Concluir exercício');

    expect(dialogo().props.visible).toBe(true);
  });

  it.each([
    ['repetições', {}],
    ['sustentação', { trackingTypeSnapshot: 'hold', exercicioId: 'seed-ex-257', duracaoRecomendadaSegundos: 40 }],
  ])('registrar série de %s com carga inválida também mostra o erro no campo', async (_tipo, over) => {
    await abrir([exercicio('se1', over)]);
    await digitar('abc');
    await tocar('Registrar série');

    expect(textos().filter((x) => x === ERRO)).toHaveLength(1);
    expect(p.onRegistrarSerie).not.toHaveBeenCalled();
  });
});

describe('bi-set com exercício de carga opcional', () => {
  const grupo = (prefixo = '') => [
    exercicio(`${prefixo}a`, { grupoId: 'g1' }),
    exercicio(`${prefixo}b`, { grupoId: 'g1', exercicioId: 'supino', trackingTypeSnapshot: 'reps_load', cargaPadrao: 40 }),
  ];
  const lote = () => vi.mocked(p.onRegistrarSeriesEmLote).mock.calls[0][0].map((i) => [i.sessaoExercicioId, i.cargaKg]);

  it('só o rótulo do exercício de carga opcional diz "opcional", rolando e digitando', async () => {
    await abrir(grupo());
    const rotulos = () => textos().filter((x) => x.startsWith('Carga (kg)'));
    expect(rotulos()).toEqual([ROTULO, 'Carga (kg)']);

    await tocar('Digitar');
    expect(rotulos()).toEqual([ROTULO, 'Carga (kg)']);
  });

  it('a carga rolada aparece com vírgula ao digitar', async () => {
    await abrir(grupo());
    const seletor = todos('PickerCarousel').find((n) => n.props.count === KG_VALUES.length)!;
    await act(async () => { seletor.props.onChangeIndex(kgToIndex(2.5)); });
    await tocar('Digitar');

    expect(campo().props.value).toBe('2,5');
  });

  it('campo vazio registra sem carga, sem recusar o conjunto', async () => {
    await abrir(grupo());
    await tocar('Digitar');
    await digitar('');
    await tocar('Registrar bi-set');

    expect(lote()).toEqual([['a', 0], ['b', 40]]);
  });

  it.each(['Registrar bi-set', 'Concluir exercício'])('carga inválida em "%s": erro no campo e nada gravado', async (botao) => {
    await abrir(grupo());
    await tocar('Digitar');
    await digitar('abc');
    await tocar(botao);

    expect(textos()).toContain(ERRO);
    expect(dialogo().props.visible).toBe(false);
    await confirmar();
    expect(p.onRegistrarSeriesEmLote).not.toHaveBeenCalled();
    expect(p.onToggleRealizadoGrupo).not.toHaveBeenCalled();

    await digitar('3');
    expect(textos()).not.toContain(ERRO);
  });

  it('registrar ou confirmar duas vezes seguidas grava um lote só', async () => {
    await abrir(grupo());
    const registrar = todos('Pressable').find((n) => n.findAll((f) => [f.props.children].flat(3).join('').includes('Registrar bi-set')).length > 0)!.props.onPress;
    await act(async () => { await Promise.all([registrar(), registrar()]); });
    expect(p.onRegistrarSeriesEmLote).toHaveBeenCalledTimes(1);

    await tocar('Concluir exercício');
    const { onConfirm } = dialogo().props;
    await act(async () => { onConfirm(); onConfirm(); });
    expect(p.onRegistrarSeriesEmLote).toHaveBeenCalledTimes(2);
    expect(p.onToggleRealizadoGrupo).toHaveBeenCalledTimes(1);
  });

  it('registro que falha no segundo exercício: tentar de novo não repete o primeiro', async () => {
    await abrir(grupo());
    vi.mocked(p.onRegistrarSeriesEmLote).mockResolvedValue(false);
    await tocar('Registrar bi-set');
    expect(textos()).toContain('Não foi possível registrar as séries.');

    const [a, b] = grupo();
    comExercicios([{ ...a, series: [serie({ sessaoExercicioId: 'a' })] } as unknown as SessaoExercicioComSeries, b]);
    await act(async () => { r.update(arvore()); });
    await tocar('Registrar bi-set');
    expect(lote()).toEqual([['b', 40]]);
    expect(textos()).not.toContain('Não foi possível registrar as séries.');
  });

  it('concluir com falha no lote não marca o grupo como feito', async () => {
    await abrir(grupo());
    vi.mocked(p.onRegistrarSeriesEmLote).mockResolvedValue(false);
    await tocar('Concluir exercício');
    await confirmar();

    expect(textos()).toContain('Não foi possível registrar as séries.');
    expect(p.onToggleRealizadoGrupo).not.toHaveBeenCalled();
  });

  it('avisa sobre o personal só na ficha e só uma vez', async () => {
    await abrir(grupo());
    expect(textos()).not.toContain(AVISO);

    await abrir(grupo('s1:'));
    expect(textos().filter((x) => x === AVISO)).toHaveLength(1);
  });
});
