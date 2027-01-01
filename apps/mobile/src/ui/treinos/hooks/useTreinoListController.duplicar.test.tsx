import { createElement } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';

import { type TreinoListControllerDependencies, type TreinoListControllerState, useTreinoListController } from './useTreinoListController';

vi.mock('../../shared/i18n', () => ({ useLocale: () => 'pt-BR', translate: (_l: string, chave: string) => chave }));

/** #306: a cópia pode esperar a vez no banco; um segundo toque antes do próximo render criaria outra. */
it('dois toques em "Duplicar" criam uma cópia só, e depois dela dá para duplicar de novo', async () => {
  const duplicar = vi.fn(async () => ({ id: 'copia' }));
  const dependencies = {
    listTreinos: { execute: async () => [] }, countExerciciosByTreino: async () => ({}), duplicarTreino: { execute: duplicar },
    onTreinosSincronizados: () => () => {}, logger: { error: () => {} },
  } as unknown as TreinoListControllerDependencies;
  let estado!: TreinoListControllerState;
  const Sonda = () => { estado = useTreinoListController(dependencies, () => {}); return null; };
  await act(async () => { TestRenderer.create(createElement(Sonda)); });

  await act(async () => { await Promise.all([estado.onDuplicate('a'), estado.onDuplicate('a')]); });
  expect(duplicar).toHaveBeenCalledTimes(1);
  await act(async () => { await estado.onDuplicate('a'); });
  expect(duplicar).toHaveBeenCalledTimes(2);
});
