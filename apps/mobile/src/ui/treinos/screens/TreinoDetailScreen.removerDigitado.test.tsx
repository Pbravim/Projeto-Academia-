import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';

import type { TreinoExercicioPrimitives } from '../../../domain/treinos/entities/TreinoExercicio';
import { type TreinoDetailControllerDependencies, useTreinoDetailController } from '../hooks/useTreinoDetailController';

import { TreinoDetailScreen } from './TreinoDetailScreen';

/** Remover um exercício com recomendações digitadas e não salvas: "Desfazer" tem de devolvê-las. Tela e controlador de verdade. */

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

async function montar(salvar?: () => Promise<void>) {
  let salvos = [te('a', 1), te('b', 2)];
  const mudar = (id: string, campos: Partial<TreinoExercicioPrimitives>) => { salvos = salvos.map((x) => (x.id === id ? { ...x, ...campos } : x)); };
  const remover = vi.fn(async (id: string) => { salvos = salvos.filter((x) => x.id !== id); });
  const gravar = vi.fn(salvar ?? (async (...[id, seriesRecomendadas, execucoesRecomendadas, cargaPadrao, tempoDescansoSegundos]:
  Parameters<TreinoDetailControllerDependencies['updateRecomendacoes']>) => {
    mudar(id, { seriesRecomendadas, execucoesRecomendadas, cargaPadrao, tempoDescansoSegundos });
  }));
  const dependencies = {
    listTreinoExercicios: { execute: async () => salvos }, listAlternativas: async () => [],
    listExercises: { execute: async () => ['ex-a', 'ex-b'].map((id) => ({ id, name: id, groupMuscles: ['Peito'], nameVariations: [] })) },
    removeExercicioDoTreino: { execute: remover }, updateRecomendacoes: gravar,
    updateFaixa: async (id: string, execucoesMaximas: number | null, rirAlvo: number | null) => { mudar(id, { execucoesMaximas, rirAlvo }); },
    desfazerRemocao: { execute: async ({ antes }: { antes: TreinoExercicioPrimitives[] }) => { salvos = antes; } }, logger: { error: vi.fn() },
  } as unknown as TreinoDetailControllerDependencies;
  const Tela = () => createElement(TreinoDetailScreen, useTreinoDetailController(treino, dependencies, vi.fn(), vi.fn()));
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(createElement(Tela)); });
  const cartao = (id: string) => r.root.findAll((n) => (n.type as unknown) === 'Cartao')
    .find((n) => (n.props.item as { treinoExercicioId: string }).treinoExercicioId === id);
  const desfazer = () => r.root.find((n) => n.props.testID === 'exercicio-removido' && (n.type as unknown) === 'View')
    .find((n) => (n.type as unknown) === 'Pressable');
  return { cartao, desfazer, gravar, remover };
}

it('desfazer traz de volta o que estava digitado', async () => {
  const { cartao, desfazer, gravar } = await montar();
  await act(async () => {
    cartao('b')!.props.onChangeRecs('5', '8', '42,5', '120');
    cartao('b')!.props.onChangeFaixa('12', '2');
  });
  await act(async () => { cartao('b')!.props.onDesvincular(); });
  expect(cartao('b')).toBeUndefined();
  expect(gravar).toHaveBeenCalledExactlyOnceWith('b', 5, 8, 42.5, 120);

  await act(async () => { desfazer().props.onPress(); });
  expect(cartao('b')!.props).toMatchObject({
    seriesRecomendadas: 5, execucoesRecomendadas: 8, cargaPadrao: 42.5, tempoDescansoSegundos: 120, execucoesMaximas: 12, rirAlvo: 2,
  });
});

it('sem nada digitado, remover não grava recomendação', async () => {
  const { cartao, gravar, remover } = await montar();
  await act(async () => { cartao('b')!.props.onDesvincular(); });
  expect(gravar).not.toHaveBeenCalled();
  expect(remover).toHaveBeenCalledExactlyOnceWith('b');
});

it('se o digitado não pôde ser salvo, o exercício fica no treino em vez de perdê-lo', async () => {
  const { cartao, remover } = await montar(async () => { throw new Error('banco ocupado'); });
  await act(async () => { cartao('b')!.props.onChangeRecs('5', '8', '42,5', '120'); });
  await act(async () => { cartao('b')!.props.onDesvincular(); });
  expect(remover).not.toHaveBeenCalled();
  expect(cartao('b')).toBeDefined();
});
