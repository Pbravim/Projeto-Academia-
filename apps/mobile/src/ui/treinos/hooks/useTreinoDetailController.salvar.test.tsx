import { expect, it, vi } from 'vitest';

import { act, renderHook } from '../../../test/renderHook';

import { type TreinoDetailControllerDependencies, useTreinoDetailController } from './useTreinoDetailController';

vi.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'pt-BR' }] }));
vi.mock('expo-sqlite', () => ({}));

it('salvar recomendações e faixa diz se deu certo', async () => {
  const falhar = async () => { throw new Error('banco ocupado'); };
  const updateRecomendacoes = vi.fn(async () => {});
  const updateFaixa = vi.fn(async () => {});
  const deps = {
    listTreinoExercicios: { execute: async () => [] }, listExercises: { execute: async () => [] }, listAlternativas: async () => [],
    updateRecomendacoes, updateFaixa, logger: { error: vi.fn(), info: vi.fn() },
  } as unknown as TreinoDetailControllerDependencies;
  const treino = { id: 't1', name: 'Peito', objetivo: null, createdAt: '', updatedAt: '' };
  const { result } = await renderHook(() => useTreinoDetailController(treino, deps, vi.fn(), vi.fn()));
  const salvar = async () => {
    let respostas: unknown[] = [];
    await act(async () => {
      respostas = [
        await result.current.onUpdateRecomendacoes('te1', 3, 10, null, 60),
        await result.current.onUpdateFaixa!('te1', 12, 2),
      ];
    });
    return respostas;
  };

  expect(await salvar()).toEqual([true, true]);
  updateRecomendacoes.mockImplementation(falhar);
  updateFaixa.mockImplementation(falhar);
  expect(await salvar()).toEqual([false, false]);
  expect(result.current.errorMessage).toBeTruthy();
});
