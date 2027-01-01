import { createElement, type ReactNode } from 'react';
import TestRenderer, { type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TreinoExercicioPrimitives } from '../../../domain/treinos/entities/TreinoExercicio';
import { act, renderHook } from '../../../test/renderHook';
import { AvisoExercicioRemovido } from '../components/AvisoExercicioRemovido';

import { type TreinoDetailControllerDependencies, useTreinoDetailController } from './useTreinoDetailController';

const host = vi.hoisted(() => (name: string) => (props: Record<string, unknown>) =>
  createElement(name, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  Pressable: host('Pressable'), Text: host('Text'), View: host('View'), StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../../shared/i18n', () => ({
  translate: (_l: string, chave: string) => chave, useLocale: () => 'pt-BR',
  useT: () => (chave: string, v: { nome?: string } = {}) => [chave, v.nome].filter(Boolean).join(' '),
}));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));

/** O ✕ de um exercício do treino apagava na hora, sem volta: agora a remoção pode ser desfeita. */

const te = (id: string, exercicioId: string, ordem: number): TreinoExercicioPrimitives => ({
  id, treinoId: 't1', exercicioId, ordem, seriesRecomendadas: 3, execucoesRecomendadas: 10, cargaPadrao: null, tempoDescansoSegundos: null,
  metodo: 'normal', grupoId: null, duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null, intensidadeRecomendada: null,
});
const treino = { id: 't1', name: 'A', objetivo: null, createdAt: 'x', updatedAt: 'x' };
const inicial = [te('a', 'supino', 1), te('b', 'remada', 2)];

async function montar(over: Partial<Record<keyof TreinoDetailControllerDependencies, unknown>> = {}) {
  let salvos = inicial;
  const desfazer = vi.fn(async ({ antes }: { antes: TreinoExercicioPrimitives[] }) => { salvos = antes; });
  const dependencies = {
    listTreinoExercicios: { execute: async () => salvos },
    listExercises: { execute: async () => [{ id: 'supino', name: 'Supino' }, { id: 'remada', name: 'Flexao de Braco' }] },
    removeExercicioDoTreino: { execute: vi.fn(async (id: string) => { salvos = salvos.filter((x) => x.id !== id); }) },
    desfazerRemocao: { execute: desfazer }, listAlternativas: async () => [], logger: { error: vi.fn() }, ...over,
  } as unknown as TreinoDetailControllerDependencies;
  const { result } = await renderHook(() => useTreinoDetailController(treino, dependencies, vi.fn(), vi.fn()));
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  return { result, desfazer, ids: () => result.current.treinoExercicios.map(({ id }) => id) };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('Treino — desfazer a remoção de um exercício', () => {
  it('remover oferece desfazer, e desfazer devolve o exercício', async () => {
    const { result, desfazer, ids } = await montar();
    await act(async () => { await result.current.onRemoveExercicio('b'); });
    expect(ids()).toEqual(['a']);
    expect(result.current.remocaoPendente).toMatchObject({ id: 'b', nome: 'Flexao de Braco', falhou: false });

    await act(async () => { await result.current.onDesfazerRemocao!(); });
    expect(desfazer).toHaveBeenCalledExactlyOnceWith({ removidoId: 'b', antes: inicial });
    expect(ids()).toEqual(['a', 'b']);
    expect(result.current.remocaoPendente).toBeNull();
  });

  it('a oferta some sozinha depois de alguns segundos', async () => {
    const { result } = await montar();
    await act(async () => { await result.current.onRemoveExercicio('b'); });
    await act(async () => { await vi.advanceTimersByTimeAsync(5_900); });
    expect(result.current.remocaoPendente).not.toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(result.current.remocaoPendente).toBeNull();
  });

  it('se não deu para devolver, avisa e deixa tentar de novo', async () => {
    const execute = vi.fn().mockRejectedValueOnce(new Error('banco ocupado')).mockResolvedValue(undefined);
    const { result } = await montar({ desfazerRemocao: { execute } });
    await act(async () => { await result.current.onRemoveExercicio('b'); });
    await act(async () => { await result.current.onDesfazerRemocao!(); });
    expect(result.current.remocaoPendente).toMatchObject({ id: 'b', falhou: true });
    await act(async () => { await result.current.onDesfazerRemocao!(); });
    expect(execute).toHaveBeenCalledTimes(2);
    expect(result.current.remocaoPendente).toBeNull();
  });

  it('duas remoções antes de a tela se refazer: a segunda guarda o treino já sem o primeiro', async () => {
    const { result, desfazer } = await montar();
    const { onRemoveExercicio } = result.current; // o segundo toque usa a mesma tela do primeiro
    await act(async () => { await onRemoveExercicio('a'); await onRemoveExercicio('b'); });
    await act(async () => { await result.current.onDesfazerRemocao!(); });
    expect(desfazer).toHaveBeenCalledExactlyOnceWith({ removidoId: 'b', antes: [inicial[1]] });
  });

  it('se a remoção falhou, não há o que desfazer', async () => {
    const { result } = await montar({ removeExercicioDoTreino: { execute: async () => { throw new Error('falhou'); } } });
    await act(async () => { await result.current.onRemoveExercicio('b'); });
    expect(result.current.remocaoPendente).toBeNull();
    expect(result.current.errorMessage).toBe('treinos.detail.errors.remove');
  });
});

describe('AvisoExercicioRemovido', () => {
  const desenhar = async (falhou: boolean, onDesfazer = vi.fn()) => {
    let r!: ReactTestRenderer;
    await act(async () => {
      r = TestRenderer.create(createElement(AvisoExercicioRemovido, { remocao: { id: 'b', nome: 'Flexao de Braco', antes: [], falhou }, onDesfazer }));
    });
    const nos = (tipo: string) => r.root.findAll((n) => (n.type as unknown) === tipo);
    return { onDesfazer, botao: nos('Pressable')[0], textos: nos('Text').map((n) => n.props.children) };
  };

  it('diz o que saiu, com acento, e tem botão de 48 para desfazer', async () => {
    const { botao, textos, onDesfazer } = await desenhar(false);
    expect(textos).toEqual(['treinos.detail.exercicioRemovido Flexão de Braço', 'treinos.detail.desfazer']);
    expect(botao.props.style({ pressed: false })[0].minHeight).toBe(48);
    await act(async () => { botao.props.onPress(); });
    expect(onDesfazer).toHaveBeenCalledOnce();
  });

  it('na falha, troca a frase', async () => {
    expect((await desenhar(true)).textos[0]).toBe('treinos.detail.exercicioNaoRestaurado Flexão de Braço');
  });
});
