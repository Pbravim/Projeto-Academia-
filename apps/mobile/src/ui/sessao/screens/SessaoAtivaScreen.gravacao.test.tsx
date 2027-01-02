import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RegistrarSerieInput } from '../../../application/sessoes/use-cases/RegistrarSerieUseCase';
import type { SessaoTreinoPrimitives } from '../../../domain/sessoes/entities/SessaoTreino';
import { SessaoValidationError } from '../../../domain/sessoes/errors/SessaoValidationError';
import { EsperaDaTransacaoEsgotadaError } from '../../../domain/shared/errors/EsperaDaTransacaoEsgotadaError';
import { ptBR } from '../../shared/i18n/translations/pt-BR';
import { type SessaoAtivaControllerDependencies, useSessaoAtivaController } from '../hooks/useSessaoAtivaController';

import { SessaoAtivaScreen } from './SessaoAtivaScreen';

/** #306: o que a pessoa vê e o que fica gravado quando uma gravação falha, com o controller e as telas reais. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), TextInput: host('TextInput'), ScrollView: host('ScrollView'),
  KeyboardAvoidingView: host('KeyboardAvoidingView'), Pressable: host('Pressable'),
  Platform: { OS: 'android' }, StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../components/PickerCarousel', () => ({ PickerCarousel: () => null }));
vi.mock('../components/RestTimerBanner', () => ({ RestTimerBanner: host('Descanso') }));
vi.mock('../components/AddExercicioSection', () => ({ AddExercicioSection: () => null }));
vi.mock('../components/ExercicioCard', () => ({ ExercicioCard: host('ExercicioCard') }));
vi.mock('../components/SubstituirExercicioModal', () => ({ SubstituirExercicioModal: () => null }));
vi.mock('../components/SeriesRegistradasList', () => ({ SeriesRegistradasList: () => null }));
vi.mock('../../exercises/components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: () => null }));
vi.mock('../../exercises/exerciseMetadataLabels', () => ({ metadataLabel: (_t: string, v: string) => v }));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: host('ConfirmDialog') }));
vi.mock('../../shared/components/JanelaDoApp', () => ({ JanelaDoApp: () => null }));
vi.mock('../../shared/hooks/useAndroidBack', () => ({ useAndroidBack: vi.fn() }));
vi.mock('../../shared/exerciseMedia', () => ({ resolveThumbSource: () => null, resolveThumbSourceOrPlaceholder: () => ({ uri: 'x' }) }));
vi.mock('../../shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(colors), useTheme: () => colors };
});
vi.mock('../../shared/i18n', async () => {
  const { translate } = await import('../../shared/i18n/core');
  return { translate, useT: () => (key: string, opts?: Record<string, unknown>) => translate('pt-BR', key, opts), useLocale: () => 'pt-BR' };
});

const { registrarSerie: ERRO_SERIE, registrarSeries: ERRO_SERIES } = ptBR.sessao.errors;
const AVISO_A = 'Supino: parte das séries não foi gravada. Abra o exercício, confira e registre de novo o que falta.';
const RETOMADA_B = 'Último registro incompleto. Falta gravar: Remada. Ao registrar de novo, só o que falta será gravado.';

const sessao = { id: 's1', treinoId: 't1', treinoNomeSnapshot: 'A', dataHoraInicio: '2027-01-01T10:00:00.000Z', dataHoraFim: null, status: 'em_andamento' } as SessaoTreinoPrimitives;
const exercicio = (id: string, nome: string, over: Record<string, unknown> = {}) => ({
  id, sessaoTreinoId: 's1', exercicioId: `ex-${id}`, ordem: 0, nomeSnapshot: nome, grupoMuscularSnapshot: 'Peito', categoriaSnapshot: '',
  equipamentoSnapshot: null, musculoAlvoSnapshot: [], movementPatternSnapshot: null, realizado: false, seriesRecomendadas: 3,
  execucoesRecomendadas: 8, cargaPadrao: 40, tempoDescansoSegundos: 60, metodo: 'normal', grupoId: null, trackingTypeSnapshot: 'reps_load',
  duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null, intensidadeRecomendada: null,
  substituidoPorExercicioId: null, substituicaoMotivo: null, nomeOriginalSnapshot: null, ...over,
});

/** O "banco": só muda quando a gravação dá certo. */
let exercicios: ReturnType<typeof exercicio>[];
let gravadas: { id: string; sessaoExercicioId: string; ordem: number }[];
let falharGravacao: (input: RegistrarSerieInput) => boolean;
let falharReleitura: boolean;
/** A série entra no banco, mas quem gravou recebe erro. */
let erroDepoisDeGravar: boolean;
/** Lança para a gravação de "feito" ou a exclusão de série deste exercício falhar. */
let falharOutra: (sessaoExercicioId: string) => void;
const semVez = () => { throw new EsperaDaTransacaoEsgotadaError(); };
let controle: ReturnType<typeof useSessaoAtivaController>;
/** Com valor, as gravações esperam por ela. */
let porta: Promise<void> | null;
let finalizar: ReturnType<typeof vi.fn<() => Promise<void>>>;
let r: ReactTestRenderer;

const quantas = (id: string) => gravadas.filter((s) => s.sessaoExercicioId === id).length;
const feito = (id: string) => exercicios.find((e) => e.id === id)!.realizado;

const dependencias = () => ({
  getSessaoDetalhe: {
    execute: async () => {
      if (falharReleitura) throw new Error('leitura');
      return { sessao, exercicios: exercicios.map((se) => ({ sessaoExercicio: { ...se }, series: gravadas.filter((s) => s.sessaoExercicioId === se.id), mediaOnline: null, mediaLocal: null })) };
    },
  },
  registrarSerie: {
    execute: async (input: RegistrarSerieInput) => {
      await porta;
      if (falharGravacao(input)) throw new Error('disco cheio');
      const serie = { id: `n${gravadas.length}`, tipoSerie: 'valida', ordem: quantas(input.sessaoExercicioId) + 1, ...input, observacao: input.observacao?.trim() || null };
      gravadas = [...gravadas.filter((s) => s.id !== serie.id), serie];
      if (erroDepoisDeGravar) throw new Error('no such savepoint');
      return serie;
    },
  },
  removerSegmento: { execute: async () => undefined },
  deleteSerie: { execute: async (id: string) => { falharOutra(gravadas.find((s) => s.id === id)!.sessaoExercicioId); gravadas = gravadas.filter((s) => s.id !== id); } },
  restaurarSerie: { execute: async (serie: (typeof gravadas)[number]) => { gravadas = [...gravadas, serie]; } },
  toggleExercicioRealizado: {
    execute: async (id: string) => {
      await porta;
      falharOutra(id);
      exercicios = exercicios.map((e) => (e.id === id ? { ...e, realizado: !e.realizado } : e));
    },
  },
  sugerirProgressao: { executeLote: async () => new Map() },
  finalizarSessao: { execute: finalizar },
  getDecisaoFinalizacao: { execute: async () => ({ tipo: 'nenhuma' }) },
  logger: { info: vi.fn(), error: vi.fn() },
}) as unknown as SessaoAtivaControllerDependencies;

const todos = (tipo: string) => r.root.findAll((n) => n.type === (tipo as never));
const textos = () => todos('Text').map((n) => [n.props.children].flat(3).join(''));
const botao = (texto: string) => todos('Pressable').find((n) => n.findAll((f) => f.type === ('Text' as never)
  && [f.props.children].flat(3).join('').includes(texto)).length > 0)!;
const tocar = (texto: string) => act(async () => { await botao(texto).props.onPress(); });
/** Toca sem esperar a ação terminar. */
const tocarSemEsperar = (texto: string) => act(async () => { void botao(texto).props.onPress(); });
const voltar = () => tocar('←');
const abrirCartao = (i = 0) => act(async () => { todos('ExercicioCard')[i].props.onPress(); });
const confirmar = () => act(async () => { todos('ConfirmDialog')[0].props.onConfirm(); });
const campoObs = () => todos('TextInput').find((n) => n.props.placeholder === ptBR.sessao.common.observacaoPlaceholder)!;
const digitarCargaDoDegrau = (texto: string) => act(async () => {
  todos('TextInput').find((n) => n.props.value === '' && n.props.placeholder !== ptBR.sessao.common.observacaoPlaceholder)!.props.onChangeText(texto);
});

const iniciar = async (lista: ReturnType<typeof exercicio>[]) => {
  exercicios = lista;
  const deps = dependencias();
  const Sessao = () => {
    controle = useSessaoAtivaController(sessao, deps, () => undefined, () => undefined);
    return createElement(SessaoAtivaScreen, controle);
  };
  await act(async () => { r = TestRenderer.create(createElement(Sessao)); });
};
const fecharPorta = () => {
  let abrir!: () => void;
  porta = new Promise<void>((resolve) => { abrir = resolve; });
  return () => act(async () => { abrir(); porta = null; });
};

beforeEach(() => {
  gravadas = [];
  falharGravacao = () => false;
  falharReleitura = false;
  erroDepoisDeGravar = false;
  falharOutra = () => undefined;
  porta = null;
  finalizar = vi.fn(async () => undefined);
});

describe('registrar uma série', () => {
  it.each<[string, Record<string, unknown>]>([
    ['carga e repetições', {}],
    ['cardio', { trackingTypeSnapshot: 'cardio', duracaoRecomendadaSegundos: 600 }],
    ['sustentação', { trackingTypeSnapshot: 'hold', duracaoRecomendadaSegundos: 40 }],
    ['só repetições', { trackingTypeSnapshot: 'reps_only' }],
  ])('%s: se não gravou, mostra o erro, não inicia o descanso e mantém a observação; repetir grava uma vez', async (_tipo, over) => {
    await iniciar([exercicio('a', 'Supino', over)]);
    await abrirCartao();
    await act(async () => { campoObs().props.onChangeText('pegada aberta'); });
    falharGravacao = () => true;
    await tocar('Registrar série');

    expect(textos()).toContain(ERRO_SERIE);
    expect(todos('Descanso')).toHaveLength(0);
    expect(campoObs().props.value).toBe('pegada aberta');

    falharGravacao = () => false;
    await tocar('Registrar série');
    expect(quantas('a')).toBe(1);
    expect(textos()).not.toContain(ERRO_SERIE);
    expect(todos('Descanso')).toHaveLength(1);
    expect(campoObs().props.value).toBe('');
  });

  it('dois toques antes do próximo render gravam uma série só', async () => {
    await iniciar([exercicio('a', 'Supino')]);
    await abrirCartao();
    const { onPress } = botao('Registrar série').props;
    await act(async () => { onPress(); onPress(); });
    expect(quantas('a')).toBe(1);

    await tocar('Registrar série');
    expect(quantas('a')).toBe(2);
  });

  it('com a série ainda gravando, "Concluir exercício" não abre com a contagem antiga', async () => {
    await iniciar([exercicio('a', 'Supino')]);
    await abrirCartao();
    const { onPress: registrar } = botao('Registrar série').props;
    const { onPress: concluir } = botao('Concluir exercício').props;
    await act(async () => { registrar(); concluir(); });
    expect(todos('ConfirmDialog')[0].props.visible).toBe(false);
  });

  it('com degrau: gravou mas a releitura falhou, a série aparece e não há erro de gravação', async () => {
    await iniciar([exercicio('a', 'Supino', { metodo: 'drop_set' })]);
    await abrirCartao();
    await digitarCargaDoDegrau('20');
    falharReleitura = true;
    await tocar('Registrar série');

    expect(gravadas[0]).toMatchObject({ segmentos: [{ cargaKg: 20 }] });
    expect(textos().join(' ')).toContain('1/3');
    expect(textos()).not.toContain(ERRO_SERIE);
  });
});

describe('o banco acusa erro, mas a série entrou', () => {
  it('avulsa: a tela mostra a série e não o erro; a próxima é outra série', async () => {
    await iniciar([exercicio('a', 'Supino')]);
    await abrirCartao();
    erroDepoisDeGravar = true;
    await tocar('Registrar série');
    expect(textos()).not.toContain(ERRO_SERIE);
    expect(textos().join(' ')).toContain('1/3');

    erroDepoisDeGravar = false;
    await tocar('Registrar série');
    expect(quantas('a')).toBe(2);
    expect(textos().join(' ')).toContain('2/3');
  });

  it('sem conseguir conferir, mostra o erro; repetir não cria a segunda, e a seguinte volta a ser nova', async () => {
    await iniciar([exercicio('a', 'Supino')]);
    await abrirCartao();
    erroDepoisDeGravar = true;
    falharReleitura = true;
    await tocar('Registrar série');
    expect(textos()).toContain(ERRO_SERIE);

    erroDepoisDeGravar = false;
    falharReleitura = false;
    await tocar('Registrar série');
    expect(quantas('a')).toBe(1);
    await tocar('Registrar série');
    expect(quantas('a')).toBe(2);
  });

  it('a correção feita depois de uma falha não é dada como gravada se só a tentativa anterior entrou', async () => {
    await iniciar([exercicio('a', 'Supino')]);
    const pedido = { sessaoExercicioId: 'a', cargaKg: 40, repeticoes: 8 };
    const registrar = async (input: RegistrarSerieInput) => {
      let resultado: unknown;
      await act(async () => { resultado = await controle.onRegistrarSerie(input); });
      return resultado;
    };
    erroDepoisDeGravar = true;
    falharReleitura = true;
    await registrar(pedido);
    falharReleitura = false;
    falharGravacao = () => true;
    expect(await registrar({ ...pedido, cargaKg: 42 })).toEqual({ erro: ERRO_SERIE });
    expect(await registrar({ ...pedido, segmentos: [{ cargaKg: 20, repeticoes: 8 }] })).toEqual({ erro: ERRO_SERIE });

    falharGravacao = () => false;
    erroDepoisDeGravar = false;
    expect(await registrar({ ...pedido, cargaKg: 42 })).toBe(true);
    expect(gravadas).toMatchObject([{ cargaKg: 42 }]);
  });

  it('a série que apareceu na releitura é dela mesma: registrar de novo cria outra', async () => {
    await iniciar([exercicio('a', 'Supino')]);
    await abrirCartao();
    erroDepoisDeGravar = true;
    falharReleitura = true;
    await tocar('Registrar série');
    erroDepoisDeGravar = false;
    falharReleitura = false;
    // Uma ação qualquer que relê a sessão traz a série para a tela.
    await act(async () => { await controle.onRemoverSegmento('x'); });
    expect(textos().join(' ')).toContain('1/3');

    await tocar('Registrar série');
    expect(quantas('a')).toBe(2);
  });

  it('lote e bi-set: repetir completa o que falta sem duplicar', async () => {
    await iniciar([exercicio('a', 'Supino')]);
    await abrirCartao();
    erroDepoisDeGravar = true;
    falharReleitura = true;
    await tocar('Concluir exercício');
    await confirmar();
    expect(textos()).toContain(ERRO_SERIES);
    erroDepoisDeGravar = false;
    falharReleitura = false;
    await tocar('Concluir exercício');
    await confirmar();
    expect([quantas('a'), feito('a')]).toEqual([3, true]);

    await iniciar([exercicio('c', 'Supino', { grupoId: 'g' }), exercicio('d', 'Remada', { grupoId: 'g' })]);
    await act(async () => { botao('Supino').props.onPress(); });
    erroDepoisDeGravar = true;
    falharReleitura = true;
    await tocar('Registrar bi-set');
    erroDepoisDeGravar = false;
    falharReleitura = false;
    await tocar('Registrar bi-set');
    expect([quantas('c'), quantas('d')]).toEqual([1, 1]);
  });
});

describe('espera e falha no exercício', () => {
  const { esperaEsgotada: SEM_VEZ, removerSerie: ERRO_REMOVER, finalizar: ERRO_FINALIZAR, atualizarExercicios: ERRO_MARCAR } = ptBR.sessao.errors;
  const AGUARDE = ptBR.sessao.common.salvandoAguarde;
  const quantasVezes = (texto: string) => textos().filter((x) => x === texto).length;

  it('"Próximo" mostra a espera; se não marcou como feito, fica no exercício com o motivo, e repetir segue', async () => {
    await iniciar([exercicio('a', 'Supino'), exercicio('b', 'Remada')]);
    await abrirCartao();
    const abrirPorta = fecharPorta();
    falharOutra = semVez;
    await tocarSemEsperar('Próximo exercício');
    expect(botao(AGUARDE).props).toMatchObject({ disabled: true, accessibilityState: { busy: true } });
    await abrirPorta();
    expect(textos()).toEqual(expect.arrayContaining(['Supino', SEM_VEZ]));
    expect(textos()).not.toContain('Remada');

    falharOutra = () => undefined;
    await tocar('Próximo exercício');
    expect(textos()).toContain('Remada');
    expect(textos()).not.toContain(SEM_VEZ);
    expect(feito('a')).toBe(true);
  });

  it('voltar enquanto "Próximo" marca o exercício cancela o avanço', async () => {
    await iniciar([exercicio('a', 'Supino'), exercicio('b', 'Remada')]);
    await abrirCartao();
    const abrirPorta = fecharPorta();
    await tocarSemEsperar('Próximo exercício');
    await voltar();
    await abrirPorta();
    expect(todos('ExercicioCard')).toHaveLength(2);
    expect(feito('a')).toBe(true);
  });

  it('"Concluir" que grava as séries mas não marca como feito avisa; repetir só marca', async () => {
    await iniciar([exercicio('a', 'Supino')]);
    await abrirCartao();
    falharOutra = semVez;
    await tocar('Concluir exercício');
    await confirmar();
    expect(textos()).toContain(SEM_VEZ);
    falharOutra = () => undefined;
    await tocar('Concluir exercício');
    await confirmar();
    expect([quantas('a'), feito('a')]).toEqual([3, true]);
  });

  it('"Finalizar" no exercício mostra a espera e, se falhar, o erro', async () => {
    await iniciar([exercicio('a', 'Supino')]);
    await abrirCartao();
    await tocar('Registrar série');
    let recusar!: (erro: Error) => void;
    finalizar.mockImplementationOnce(() => new Promise((_, reject) => { recusar = reject; }));
    await tocarSemEsperar('Finalizar sessão');
    expect(botao(AGUARDE).props.disabled).toBe(true);
    await act(async () => { recusar(new Error('disco cheio')); });
    expect(textos()).toContain(ERRO_FINALIZAR);
    expect(botao('Finalizar sessão').props.disabled).toBe(false);
  });

  it('apagar série que falha avisa no exercício; fechar o aviso não esconde a próxima falha, e ele não passa para outro', async () => {
    await iniciar([exercicio('a', 'Supino'), exercicio('b', 'Remada')]);
    await abrirCartao();
    await tocar('Registrar série');
    falharOutra = () => { throw new Error('disco cheio'); };
    const apagar = () => act(async () => { await controle.onDeleteSerie(gravadas[0].id); });
    await apagar();
    expect(quantasVezes(ERRO_REMOVER)).toBe(1);
    await tocar('Entendi');
    expect(quantasVezes(ERRO_REMOVER)).toBe(0);
    await apagar();
    expect(quantasVezes(ERRO_REMOVER)).toBe(1);

    await voltar();
    expect(quantasVezes(ERRO_REMOVER)).toBe(1);
    await abrirCartao(1);
    expect(quantasVezes(ERRO_REMOVER)).toBe(0);
  });

  it('registrar sem conseguir a vez diz, uma vez só, que nada foi gravado; no lote que parou no meio, não diz', async () => {
    await iniciar([exercicio('a', 'Supino')]);
    await abrirCartao();
    falharGravacao = semVez;
    await tocar('Registrar série');
    expect([quantasVezes(SEM_VEZ), quantasVezes(ERRO_SERIE)]).toEqual([1, 0]);

    await tocar('Concluir exercício');
    await confirmar();
    expect([quantasVezes(SEM_VEZ), quantasVezes(ERRO_SERIES)]).toEqual([1, 1]);

    falharGravacao = () => (quantas('a') === 1 ? semVez() : false);
    await tocar('Concluir exercício');
    await confirmar();
    expect(quantas('a')).toBe(1);
    expect([quantasVezes(SEM_VEZ), quantasVezes(ERRO_SERIES)]).toEqual([0, 1]);
  });

  it('bi-set: se só um foi marcado, avisa e fica; repetir marca o outro sem desmarcar o primeiro', async () => {
    await iniciar([exercicio('a', 'Supino', { grupoId: 'g' }), exercicio('b', 'Remada', { grupoId: 'g' }), exercicio('c', 'Rosca')]);
    await act(async () => { botao('Supino').props.onPress(); });
    const abrirPorta = fecharPorta();
    falharOutra = (id) => { if (id === 'b') semVez(); };
    await tocarSemEsperar('Próximo exercício');
    expect(botao(AGUARDE).props.disabled).toBe(true);
    await abrirPorta();
    expect(textos()).toContain(ERRO_MARCAR);
    expect([feito('a'), feito('b')]).toEqual([true, false]);

    falharOutra = () => undefined;
    await tocar('Próximo exercício');
    expect([feito('a'), feito('b')]).toEqual([true, true]);
    expect(textos()).toContain('Rosca');
  });

  it('bi-set: apagar o par com falha em um tira da tela só a série que saiu do banco', async () => {
    await iniciar([exercicio('a', 'Supino', { grupoId: 'g' }), exercicio('b', 'Remada', { grupoId: 'g' })]);
    await act(async () => { botao('Supino').props.onPress(); });
    await tocar('Registrar bi-set');
    falharOutra = (id) => { if (id === 'b') throw new Error('disco cheio'); };
    await act(async () => { await controle.onDeleteSeries(gravadas.map((s) => s.id)); });
    expect(controle.detalhe!.exercicios.map((e) => e.series.length)).toEqual([0, 1]);
    expect(textos()).toContain(ptBR.sessao.errors.removerSeries);
  });

  it('observação com espaço no fim não faz a série gravada parecer erro', async () => {
    await iniciar([exercicio('a', 'Supino')]);
    await abrirCartao();
    await act(async () => { campoObs().props.onChangeText('pesado '); });
    erroDepoisDeGravar = true;
    await tocar('Registrar série');
    expect(textos()).not.toContain(ERRO_SERIE);
    expect(quantas('a')).toBe(1);
  });
});

it('recusa com motivo próprio: a tela mostra esse motivo, não a mensagem genérica', async () => {
  await iniciar([exercicio('a', 'Supino')]);
  await abrirCartao();
  falharGravacao = () => { throw new SessaoValidationError('Sessão já encerrada.'); };
  await tocar('Registrar série');
  expect(textos()).toContain('Sessão já encerrada.');
  expect(textos()).not.toContain(ERRO_SERIE);
});

it('carga opcional digitada continua no campo depois da falha, mesmo que outra série volte à lista', async () => {
  await iniciar([exercicio('a', 'Rotação', { exercicioId: 'seed-ex-258', trackingTypeSnapshot: 'reps_only', cargaPadrao: null })]);
  await abrirCartao();
  await tocar('Registrar série');
  await tocar('Registrar série');
  await act(async () => { await controle.onDeleteSerie(gravadas[0].id); });
  const campoCarga = () => todos('TextInput').find((n) => n.props.accessibilityLabel?.toLowerCase().includes('carga'))!;
  await act(async () => { campoCarga().props.onChangeText('12'); });
  falharGravacao = () => true;
  await tocar('Registrar série');
  await act(async () => { await controle.onDesfazerExclusao!(controle.exclusoesPendentes![0].id); });

  expect(quantas('a')).toBe(2);
  expect(campoCarga().props.value).toBe('12');
});

describe('sair do exercício com a gravação em curso', () => {
  it('reabrir durante o lote e concluir de novo não grava em dobro; ao terminar, fica concluído', async () => {
    await doisExercicios();
    await abrirCartao();
    const abrirPorta = fecharPorta();
    await concluirSemEsperar();
    await voltar();
    await abrirCartao();
    expect(botao('Concluir exercício')?.props.disabled ?? true).toBe(true);
    await concluirSemEsperar();
    await abrirPorta();

    expect([quantas('a'), feito('a')]).toEqual([3, true]);
  });

  it('reabrir durante o lote que falha libera os botões, e concluir de novo grava só o que falta', async () => {
    await doisExercicios();
    await abrirCartao();
    const abrirPorta = fecharPorta();
    falharGravacao = () => quantas('a') === 1;
    await concluirSemEsperar();
    await voltar();
    await abrirCartao();
    await abrirPorta();
    expect([quantas('a'), feito('a')]).toEqual([1, false]);

    falharGravacao = () => false;
    await concluirSemEsperar();
    expect([quantas('a'), feito('a')]).toEqual([3, true]);
  });

  it.each([['entra', false], ['falha', true]])('"Finalizar sessão" na lista espera o lote em curso, que %s', async (_caso, falha) => {
    await doisExercicios();
    await abrirCartao();
    await tocar('Registrar série');
    const abrirPorta = fecharPorta();
    falharGravacao = () => falha;
    await concluirSemEsperar();
    await voltar();
    await tocarSemEsperar('Finalizar sessão');
    expect(finalizar).not.toHaveBeenCalled();
    expect(botao(ptBR.sessao.ativa.finalizando).props.disabled).toBe(true);
    await abrirPorta();

    expect(finalizar).toHaveBeenCalledTimes(falha ? 0 : 1);
    expect(quantas('a')).toBe(falha ? 1 : 3);
    expect(textos().includes(AVISO_A)).toBe(falha);
  });

  it('abrir um exercício enquanto "Finalizar sessão" espera cancela a finalização', async () => {
    await doisExercicios();
    await abrirCartao();
    await tocar('Registrar série');
    const abrirPorta = fecharPorta();
    await concluirSemEsperar();
    await voltar();
    await tocarSemEsperar('Finalizar sessão');
    await abrirCartao(1);
    await abrirPorta();

    expect(finalizar).not.toHaveBeenCalled();
    expect(textos()).toContain('Remada');
  });

  it('falhas em dois exercícios: o aviso diz os dois, e gravar um tira só ele', async () => {
    await doisExercicios();
    const abrirPorta = fecharPorta();
    falharGravacao = () => true;
    await abrirCartao();
    await concluirSemEsperar();
    await voltar();
    await abrirCartao(1);
    await concluirSemEsperar();
    await voltar();
    await abrirPorta();
    const aviso = () => textos().find((x) => x.includes('não foi gravada')) ?? '';
    expect(aviso()).toMatch(/Supino.*Remada/);

    falharGravacao = () => false;
    await abrirCartao();
    await tocar('Registrar série');
    await voltar();
    expect(aviso()).toContain('Remada');
    expect(aviso()).not.toContain('Supino');
  });

  it('tocar "Próximo" várias vezes durante a espera avança um exercício só, sem desmarcar o que foi feito', async () => {
    await iniciar([exercicio('a', 'Supino'), exercicio('b', 'Remada'), exercicio('c', 'Rosca')]);
    await abrirCartao();
    const abrirPorta = fecharPorta();
    await tocarSemEsperar('Registrar série');
    const { onPress } = botao('Próximo exercício').props;
    await act(async () => { onPress(); onPress(); });
    await abrirPorta();

    expect(textos()).toContain('Remada');
    expect(textos()).not.toContain('Rosca');
    expect([feito('a'), feito('b')]).toEqual([true, false]);
  });

  const doisExercicios = () => iniciar([exercicio('a', 'Supino'), exercicio('b', 'Remada')]);
  const concluirSemEsperar = async () => { await tocar('Concluir exercício'); await confirmar(); };

  it('"Próximo" espera; se o lote falha, fica no exercício certo, com o erro e sem marcar como feito', async () => {
    await doisExercicios();
    await abrirCartao();
    const abrirPorta = fecharPorta();
    falharGravacao = () => true;
    await concluirSemEsperar();
    await tocarSemEsperar('Próximo exercício');
    await abrirPorta();

    expect(textos()).toEqual(expect.arrayContaining(['Supino', ERRO_SERIES]));
    expect(textos()).not.toContain('Remada');
    expect(feito('a')).toBe(false);
  });

  it('"Próximo" espera; se o lote entra, segue e o exercício continua marcado como feito', async () => {
    await doisExercicios();
    await abrirCartao();
    const abrirPorta = fecharPorta();
    await concluirSemEsperar();
    await tocarSemEsperar('Próximo exercício');
    await abrirPorta();

    expect(textos()).toContain('Remada');
    expect([quantas('a'), feito('a'), feito('b')]).toEqual([3, true, false]);
  });

  it('"Finalizar sessão" não finaliza se a última série não foi gravada', async () => {
    await iniciar([exercicio('a', 'Supino')]);
    await abrirCartao();
    await tocar('Registrar série');
    const abrirPorta = fecharPorta();
    falharGravacao = () => true;
    await tocarSemEsperar('Registrar série');
    await tocarSemEsperar('Finalizar sessão');
    await abrirPorta();

    expect(finalizar).not.toHaveBeenCalled();
    expect(textos()).toContain(ERRO_SERIE);
  });

  it('voltou e abriu outro exercício: o aviso diz de qual é, acompanha até a lista e some ao gravar', async () => {
    await doisExercicios();
    await abrirCartao();
    const abrirPorta = fecharPorta();
    falharGravacao = () => true;
    await concluirSemEsperar();
    await voltar();
    await abrirCartao(1);
    await abrirPorta();
    expect(textos()).toContain(AVISO_A);
    expect(textos()).not.toContain(ERRO_SERIES);

    await voltar();
    expect(textos()).toContain(AVISO_A);
    expect(textos()).not.toContain(ERRO_SERIES);

    falharGravacao = () => false;
    await abrirCartao();
    await tocar('Registrar série');
    expect(textos()).not.toContain(AVISO_A);
  });

  it('o aviso também fecha no botão, e voltar durante a espera cancela o "Próximo"', async () => {
    await doisExercicios();
    await abrirCartao();
    const abrirPorta = fecharPorta();
    falharGravacao = ({ sessaoExercicioId }) => sessaoExercicioId === 'a';
    await concluirSemEsperar();
    await tocarSemEsperar('Próximo exercício');
    await voltar();
    await abrirPorta();
    expect(todos('ExercicioCard')).toHaveLength(2);

    await tocar('Entendi');
    expect(textos()).not.toContain(AVISO_A);
  });

  it('voltou durante a espera e a gravação entrou: não pula para o próximo nem finaliza', async () => {
    await doisExercicios();
    await abrirCartao();
    const abrirPorta = fecharPorta();
    await tocarSemEsperar('Registrar série');
    await tocarSemEsperar('Próximo exercício');
    await voltar();
    await abrirPorta();

    expect(todos('ExercicioCard')).toHaveLength(2);
    expect(quantas('a')).toBe(1);
  });
});

describe('bi-set que falha no segundo exercício', () => {
  const grupo = (overA: Record<string, unknown> = {}) => iniciar([
    exercicio('a', 'Supino', { grupoId: 'g', ...overA }), exercicio('b', 'Remada', { grupoId: 'g' }),
  ]);
  const abrirGrupo = () => act(async () => { botao('Supino').props.onPress(); });
  const soBFalha = ({ sessaoExercicioId }: RegistrarSerieInput) => sessaoExercicioId === 'b';

  it('mostra o erro sem iniciar o descanso; sair e reabrir mantém a retomada, que grava só o que faltou', async () => {
    await grupo();
    await abrirGrupo();
    falharGravacao = soBFalha;
    await tocar('Registrar bi-set');
    expect(textos()).toEqual(expect.arrayContaining([ERRO_SERIES, RETOMADA_B]));
    expect(todos('Descanso')).toHaveLength(0);

    await voltar();
    await abrirGrupo();
    expect(textos()).toContain(RETOMADA_B);
    falharGravacao = () => false;
    await tocar('Registrar bi-set');
    expect([quantas('a'), quantas('b')]).toEqual([1, 1]);
    expect(textos()).not.toContain(RETOMADA_B);

    await tocar('Registrar bi-set');
    expect([quantas('a'), quantas('b')]).toEqual([2, 2]);
  });

  it('com degrau no primeiro e a releitura também falhando, repetir não grava o primeiro de novo', async () => {
    await grupo({ metodo: 'drop_set' });
    await abrirGrupo();
    await digitarCargaDoDegrau('20');
    falharGravacao = soBFalha;
    falharReleitura = true;
    await tocar('Registrar bi-set');
    expect(gravadas).toMatchObject([{ sessaoExercicioId: 'a', segmentos: [{ cargaKg: 20 }] }]);

    falharGravacao = () => false;
    await tocar('Registrar bi-set');
    expect([quantas('a'), quantas('b')]).toEqual([1, 1]);
  });

  it('"Próximo" durante a gravação espera e, na falha, fica no bi-set', async () => {
    await grupo();
    await abrirGrupo();
    await tocar('Registrar bi-set');
    const abrirPorta = fecharPorta();
    falharGravacao = soBFalha;
    await tocarSemEsperar('Registrar bi-set');
    await tocarSemEsperar('Finalizar sessão');
    await abrirPorta();

    expect(finalizar).not.toHaveBeenCalled();
    expect(textos()).toContain(ERRO_SERIES);
    expect(feito('a')).toBe(false);
  });
});
