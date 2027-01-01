import { createElement } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { TabActivityContext } from '../../shared/tabActivity';

import { type TreinoListControllerDependencies, type TreinoListControllerState, useTreinoListController } from './useTreinoListController';

vi.mock('../../shared/i18n', () => ({ useLocale: () => 'pt-BR', translate: (_l: string, chave: string) => chave }));

/** A lista fica montada com a aba escondida: a data da última sessão muda quando a sessão é excluída na Evolução. */
describe('useTreinoListController: voltar à aba', () => {
  it('relê a última sessão de cada treino ao voltar, e só ao voltar', async () => {
    let ultimas: Record<string, string> = { a: '2026-03-03' };
    const listar = vi.fn(async () => [{ id: 'a', name: 'Peito', objetivo: null, createdAt: 'x', updatedAt: 'x' }]);
    const dependencies = {
      listTreinos: { execute: listar }, countExerciciosByTreino: async () => ({ a: 1 }),
      ultimaSessaoPorTreino: async () => ultimas, onTreinosSincronizados: () => () => {}, logger: { error: () => {} },
    } as unknown as TreinoListControllerDependencies;
    let estado!: TreinoListControllerState;
    const Sonda = () => { estado = useTreinoListController(dependencies, () => {}); return null; };
    const naAba = (ativa: boolean) => createElement(TabActivityContext.Provider, { value: ativa }, createElement(Sonda));
    let r!: ReactTestRenderer;

    await act(async () => { r = TestRenderer.create(naAba(true)); });
    expect(estado.resumos?.a.ultimaSessao).toBe('2026-03-03');
    expect(listar).toHaveBeenCalledTimes(1);

    await act(async () => { r.update(naAba(false)); });
    ultimas = {};
    expect(listar).toHaveBeenCalledTimes(1);
    await act(async () => { r.update(naAba(true)); });
    expect(estado.resumos?.a.ultimaSessao).toBeNull();
  });
});
