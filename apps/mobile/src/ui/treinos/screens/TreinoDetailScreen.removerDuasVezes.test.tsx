import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';

import type { TreinoExercicioPrimitives } from '../../../domain/treinos/entities/TreinoExercicio';
import { type TreinoDetailControllerDependencies, useTreinoDetailController } from '../hooks/useTreinoDetailController';

import { TreinoDetailScreen } from './TreinoDetailScreen';

/** Dois toques rápidos no ✕ e o aviso de que não salvou. Tela e controlador de verdade. */

const host = vi.hoisted(() => (name: string) => (props: Record<string, unknown>) =>
  createElement(name, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), BackHandler: { addEventListener: () => ({ remove: () => undefined }) },
  KeyboardAvoidingView: host('KeyboardAvoidingView'), Modal: () => null, Platform: { OS: 'android' }, Pressable: host('Pressable'),
  ScrollView: host('ScrollView'), Text: host('Text'), TextInput: host('TextInput'), View: host('View'), StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../../shared/i18n', async () => ({
  ...(await import('../../shared/i18n/core')), useLocale: () => 'pt-BR', useT: () => (chave: string) => chave,
}));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));
vi.mock('../../exercises/components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: () => null }));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: () => null }));
vi.mock('../components/ExercicioCardTreino', () => ({ ExercicioCardTreino: host('Cartao') }));
vi.mock('../components/ExercisePickerGroup', () => ({ ExercisePickerGroup: () => null }));
vi.mock('../components/SubstitutosPickerModal', () => ({ SubstitutosPickerModal: () => null }));
vi.mock('../components/ExportarTreinoButton', () => ({ ExportarTreinoButton: () => null }));

const te = (id: string, ordem: number): TreinoExercicioPrimitives => ({
  id, treinoId: 't1', exercicioId: `ex-${id}`, ordem, seriesRecomendadas: 3, execucoesRecomendadas: 10, cargaPadrao: 20, tempoDescansoSegundos: 60,
  metodo: 'normal', grupoId: null, duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null, intensidadeRecomendada: null,
  execucoesMaximas: null, rirAlvo: null,
});
const treino = { id: 't1', name: 'A', objetivo: null, createdAt: 'x', updatedAt: 'x' };
const NAO_SALVOU = 'treinos.detail.naoSalvou';

async function montar() {
  let salvos = [te('a', 1), te('b', 2), te('c', 3)];
  const banco = { falharAoSalvar: false, falharAoRemover: false };
  const remover = vi.fn(async (id: string) => {
    await Promise.resolve();
    // Como o caso de uso de verdade: remover o que já saiu é erro.
    if (banco.falharAoRemover || !salvos.some((x) => x.id === id)) throw new Error('não encontrado');
    salvos = salvos.filter((x) => x.id !== id);
  });
  const dependencies = {
    listTreinoExercicios: { execute: async () => salvos }, listAlternativas: async () => [],
    listExercises: { execute: async () => ['ex-a', 'ex-b', 'ex-c'].map((id) => ({ id, name: id, groupMuscles: ['Peito'], nameVariations: [] })) },
    removeExercicioDoTreino: { execute: remover },
    updateRecomendacoes: async (id: string, seriesRecomendadas: number | null) => {
      if (banco.falharAoSalvar) throw new Error('banco ocupado');
      salvos = salvos.map((x) => (x.id === id ? { ...x, seriesRecomendadas } : x));
    },
    logger: { error: vi.fn() },
  } as unknown as TreinoDetailControllerDependencies;
  const Tela = () => createElement(TreinoDetailScreen, useTreinoDetailController(treino, dependencies, vi.fn(), vi.fn()));
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(createElement(Tela)); });
  const cartao = (id: string) => r.root.findAll((n) => (n.type as unknown) === 'Cartao')
    .find((n) => (n.props.item as { treinoExercicioId: string }).treinoExercicioId === id);
  const textos = () => r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => [n.props.children].flat(3).join(''));
  const digitar = (id: string) => act(async () => { cartao(id)!.props.onChangeRecs('5', '10', '20', '60'); });
  const tirar = (id: string) => act(async () => { cartao(id)!.props.onDesvincular(); });
  return { banco, cartao, digitar, remover, textos, tirar };
}
const erroAoRemover = (textos: string[]) => textos.filter((t) => /remover/i.test(t) && /não foi possível/i.test(t));

it('dois toques rápidos no ✕ removem uma vez e não mostram erro', async () => {
  const { cartao, remover, textos } = await montar();
  const onDesvincular = cartao('b')!.props.onDesvincular as () => void;
  await act(async () => { onDesvincular(); onDesvincular(); });

  expect(remover).toHaveBeenCalledExactlyOnceWith('b');
  expect(cartao('b')).toBeUndefined();
  expect(erroAoRemover(textos())).toEqual([]);
});

it('toque no ✕ de um cartão que já saiu do treino, mas ainda está na tela, não mostra erro', async () => {
  const { cartao, remover, textos, tirar } = await montar();
  const onDesvincular = cartao('b')!.props.onDesvincular as () => void;
  await tirar('b');
  await act(async () => { onDesvincular(); });

  expect(remover).toHaveBeenCalledOnce();
  expect(erroAoRemover(textos())).toEqual([]);
});

it('se a remoção falhou, o ✕ volta a funcionar', async () => {
  const { banco, cartao, textos, tirar } = await montar();
  banco.falharAoRemover = true;
  await tirar('b');
  expect(erroAoRemover(textos())).toHaveLength(1);

  banco.falharAoRemover = false;
  await tirar('b');
  expect(cartao('b')).toBeUndefined();
  expect(erroAoRemover(textos())).toEqual([]);
});

it('o aviso de que não salvou some quando a remoção seguinte dá certo', async () => {
  const { banco, cartao, digitar, textos, tirar } = await montar();
  await digitar('b');
  banco.falharAoSalvar = true;
  await tirar('b');
  expect(textos()).toContain(NAO_SALVOU);

  banco.falharAoSalvar = false;
  await tirar('b');
  expect(cartao('b')).toBeUndefined();
  expect(textos()).not.toContain(NAO_SALVOU);
});

it('mas continua enquanto houver outro exercício com o digitado por salvar', async () => {
  const { banco, digitar, textos, tirar } = await montar();
  await digitar('b');
  banco.falharAoSalvar = true;
  await tirar('b');
  await tirar('a');
  expect(textos()).toContain(NAO_SALVOU);
});
