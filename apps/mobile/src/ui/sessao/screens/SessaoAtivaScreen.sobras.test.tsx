import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RegistrarSerieInput } from '../../../application/sessoes/use-cases/RegistrarSerieUseCase';
import type { SessaoTreinoPrimitives } from '../../../domain/sessoes/entities/SessaoTreino';
import { ptBR } from '../../shared/i18n/translations/pt-BR';
import { type SessaoAtivaControllerDependencies, useSessaoAtivaController } from '../hooks/useSessaoAtivaController';

import { SessaoAtivaScreen } from './SessaoAtivaScreen';

/** Sobras de #292 e #310, com o controller e as telas reais. */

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

const sessao = { id: 's1', treinoId: 't1', treinoNomeSnapshot: 'A', dataHoraInicio: '2027-01-01T10:00:00.000Z', dataHoraFim: null, status: 'em_andamento' } as SessaoTreinoPrimitives;
const exercicio = (id: string, nome: string, over: Record<string, unknown> = {}) => ({
  id, sessaoTreinoId: 's1', exercicioId: `ex-${id}`, ordem: 0, nomeSnapshot: nome, grupoMuscularSnapshot: 'Peito', categoriaSnapshot: '',
  equipamentoSnapshot: null, musculoAlvoSnapshot: [], movementPatternSnapshot: null, realizado: false, seriesRecomendadas: 3,
  execucoesRecomendadas: 8, cargaPadrao: 40, tempoDescansoSegundos: 60, metodo: 'normal', grupoId: null, trackingTypeSnapshot: 'reps_load',
  duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null, intensidadeRecomendada: null,
  substituidoPorExercicioId: null, substituicaoMotivo: null, nomeOriginalSnapshot: null, ...over,
});

let exercicios: ReturnType<typeof exercicio>[];
let gravadas: { id: string; sessaoExercicioId: string; ordem: number }[];
let falharMarcar: boolean;
let responderDegrau: (() => void) | null;
let r: ReactTestRenderer;

const dependencias = () => ({
  getSessaoDetalhe: {
    execute: async () => ({ sessao, exercicios: exercicios.map((se) => ({ sessaoExercicio: { ...se }, series: gravadas.filter((s) => s.sessaoExercicioId === se.id), mediaOnline: null, mediaLocal: null })) }),
  },
  registrarSerie: {
    execute: async (input: RegistrarSerieInput) => {
      const serie = { id: `n${gravadas.length}`, tipoSerie: 'valida', ordem: 1, ...input, observacao: null };
      gravadas = [...gravadas, serie];
      return serie;
    },
  },
  registrarSegmento: { execute: () => new Promise<void>((resolve) => { responderDegrau = resolve; }) },
  toggleExercicioRealizado: {
    execute: async (id: string) => {
      if (falharMarcar) throw new Error('disco cheio');
      exercicios = exercicios.map((e) => (e.id === id ? { ...e, realizado: !e.realizado } : e));
    },
  },
  sugerirProgressao: { executeLote: async () => new Map() },
  logger: { info: vi.fn(), error: vi.fn() },
}) as unknown as SessaoAtivaControllerDependencies;

const todos = (tipo: string) => r.root.findAll((n) => n.type === (tipo as never));
const textos = () => todos('Text').map((n) => [n.props.children].flat(3).join(''));
const botoes = (texto: string) => todos('Pressable').filter((n) => n.findAll((f) => f.type === ('Text' as never)
  && [f.props.children].flat(3).join('').includes(texto)).length > 0);
const tocar = (texto: string, i = 0) => act(async () => { await botoes(texto)[i].props.onPress(); });
const abrirCartao = () => act(async () => { todos('ExercicioCard')[0].props.onPress(); });

const iniciar = async (lista: ReturnType<typeof exercicio>[]) => {
  exercicios = lista;
  const deps = dependencias();
  const Sessao = () => createElement(SessaoAtivaScreen, useSessaoAtivaController(sessao, deps, () => undefined, () => undefined));
  await act(async () => { r = TestRenderer.create(createElement(Sessao)); });
};

beforeEach(() => {
  gravadas = [];
  falharMarcar = false;
  responderDegrau = null;
});

describe('"Retomar exercício" que não grava', () => {
  const { atualizarExercicio, atualizarExercicios } = ptBR.sessao.errors;
  const RETOMAR = ptBR.sessao.common.retomarExercicio;

  it.each([
    ['um exercício', [exercicio('a', 'Supino', { realizado: true })], atualizarExercicio, () => abrirCartao()],
    ['bi-set', [exercicio('a', 'Supino', { realizado: true, grupoId: 'g' }), exercicio('b', 'Remada', { realizado: true, grupoId: 'g' })],
      atualizarExercicios, () => tocar('Supino')],
  ])('%s: avisa, continua concluído, e repetir retoma', async (_caso, lista, erro, abrir) => {
    await iniciar(lista);
    await abrir();
    falharMarcar = true;
    await tocar(RETOMAR);

    expect(textos()).toContain(erro);
    expect(exercicios.every((e) => e.realizado)).toBe(true);
    expect(botoes(RETOMAR)[0].props.disabled).toBe(false);

    falharMarcar = false;
    await tocar(RETOMAR);
    expect(exercicios.some((e) => e.realizado)).toBe(false);
    expect(textos()).not.toContain(erro);
  });
});

it('bi-set: o degrau gravado com atraso não fecha o formulário aberto em outra série', async () => {
  await iniciar([exercicio('a', 'Supino', { grupoId: 'g' }), exercicio('b', 'Remada', { grupoId: 'g' })]);
  await tocar('Supino');
  await tocar('Registrar bi-set');
  const adicionar = ptBR.sessao.degrau.adicionar;
  const camposDoDegrau = () => todos('TextInput').length;
  const semFormulario = camposDoDegrau();

  await tocar(adicionar);
  const comFormulario = camposDoDegrau();
  const vazios = () => todos('TextInput').filter((n) => n.props.value === '' && n.props.placeholder !== ptBR.sessao.common.observacaoPlaceholder);
  await act(async () => { vazios()[0].props.onChangeText('20'); });
  await act(async () => { vazios()[0]?.props.onChangeText('6'); });
  await tocar(ptBR.common.ok);
  expect(responderDegrau).not.toBeNull();

  await tocar(adicionar, 1);
  await act(async () => { responderDegrau!(); });

  expect(comFormulario).toBeGreaterThan(semFormulario);
  expect(camposDoDegrau()).toBe(comFormulario);
});

describe('"Concluir exercício" com carga opcional', () => {
  it('escreve a carga como o resto da tela, sem a dízima inteira', async () => {
    await iniciar([exercicio('a', 'Rotação', { exercicioId: 'seed-ex-258', trackingTypeSnapshot: 'reps_only', cargaPadrao: 1 / 3 })]);
    await abrirCartao();
    await tocar(ptBR.sessao.common.concluirExercicioBtn);

    const { message } = todos('ConfirmDialog')[0].props;
    expect(message).toContain('0,333 kg × 8');
    expect(message).not.toContain('0,3333');
  });
});
