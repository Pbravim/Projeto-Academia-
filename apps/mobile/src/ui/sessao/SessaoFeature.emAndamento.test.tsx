import { createElement } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';

import { SessaoFeature, type SessaoFeatureDependencies } from './SessaoFeature';

const estado = vi.hoisted(() => ({ atual: { view: 'loading', sessaoAtiva: null } as Record<string, unknown> }));
vi.mock('./hooks/useSessaoFeatureController', () => ({ useSessaoFeatureController: () => estado.atual }));
vi.mock('./hooks/useSessaoAtivaController', () => ({ useSessaoAtivaController: () => ({ detalhe: null }) }));
vi.mock('./hooks/useSessaoDecisaoController', () => ({ useSessaoDecisaoController: () => ({}) }));
vi.mock('./components/SessaoProgressaoContext', () => ({ SessaoProgressaoProvider: () => null }));
vi.mock('./screens/SessaoAtivaScreen', () => ({ SessaoAtivaScreen: () => null }));
vi.mock('./screens/SessaoDecisaoScreen', () => ({ SessaoDecisaoScreen: () => null }));
vi.mock('./screens/SessaoInicioScreen', () => ({ SessaoInicioScreen: () => null }));
vi.mock('./screens/SessaoResumoScreen', () => ({ SessaoResumoScreen: () => null }));
vi.mock('../shared/LoadingScreen', () => ({ LoadingScreen: () => null }));

it('avisa quando uma sessão começa e quando termina', async () => {
  const avisar = vi.fn();
  const tela = () => createElement(SessaoFeature, { dependencies: {} as SessaoFeatureDependencies, onSessaoAtivaMudou: avisar });
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(tela()); });
  estado.atual = { view: 'ativa', sessaoAtiva: { id: 's1' } };
  await act(async () => { r.update(tela()); });
  expect(avisar).toHaveBeenLastCalledWith(true);
  estado.atual = { view: 'inicio', sessaoAtiva: null };
  await act(async () => { r.update(tela()); });
  expect(avisar).toHaveBeenLastCalledWith(false);
});
