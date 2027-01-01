import { createElement } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';

import { TreinoFeature, type TreinoFeatureDependencies } from './TreinoFeature';

const estado = vi.hoisted(() => ({ abrir: null as ((t: unknown) => void) | null }));
vi.mock('react-native', () => ({ BackHandler: { addEventListener: () => ({ remove: () => {} }) } }));
vi.mock('./hooks/usePlanoController', () => ({ usePlanoController: () => ({ reload: vi.fn() }) }));
vi.mock('./hooks/useTreinoListController', () => ({
  useTreinoListController: (_d: unknown, abrir: (t: unknown) => void) => {
    estado.abrir = abrir;
    return { treinos: [], reload: vi.fn() };
  },
}));
vi.mock('./hooks/useTreinoDetailController', () => ({ useTreinoDetailController: () => ({}) }));
vi.mock('./hooks/useImportarTreinoController', () => ({ useImportarTreinoController: () => ({}) }));
vi.mock('./screens/TreinoListScreen', () => ({ TreinoListScreen: () => null }));
vi.mock('./screens/ImportarTreinoScreen', () => ({ ImportarTreinoScreen: () => null }));
vi.mock('./screens/TreinoDetailScreen', () => ({ TreinoDetailScreen: (props: object) => createElement('Detalhe', props) }));

it.each([[true, 'undefined'], [false, 'function']])('treino arquivado = %s: "Começar treino" é %s', async (arquivado, esperado) => {
  const dependencies = { list: {}, detail: {}, plano: {} } as TreinoFeatureDependencies;
  let r!: ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(createElement(TreinoFeature, { dependencies, onGoToSessao: vi.fn(), onComecarTreino: vi.fn(async () => {}) }));
  });
  await act(async () => { estado.abrir!({ id: 't1', name: 'A', arquivado }); });
  expect(typeof r.root.find((n) => (n.type as unknown) === 'Detalhe').props.onComecar).toBe(esperado);
});
