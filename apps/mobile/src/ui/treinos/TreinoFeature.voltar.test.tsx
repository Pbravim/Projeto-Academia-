import { createElement } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useAndroidBack } from '../shared/hooks/useAndroidBack';
import { TabActivityContext } from '../shared/tabActivity';
import { criarPilhaDeVoltar, useFecharComVoltar, VoltarContext } from '../shared/voltar';

import { TreinoFeature, type TreinoFeatureDependencies } from './TreinoFeature';

/** Voltar do Android com o detalhe do treino aberto: nem rouba o de outra aba, nem passa na frente da tela que salva. */

const estado = vi.hoisted(() => ({
  ouvintes: [] as (() => boolean)[],
  salvarEVoltar: vi.fn(),
  abrir: null as ((t: unknown) => void) | null,
}));

vi.mock('react-native', () => ({
  BackHandler: {
    addEventListener: (_e: string, ouvinte: () => boolean) => {
      estado.ouvintes.push(ouvinte);
      return { remove: () => { estado.ouvintes = estado.ouvintes.filter((o) => o !== ouvinte); } };
    },
  },
}));
vi.mock('./hooks/usePlanoController', () => ({ usePlanoController: () => ({ reload: vi.fn() }) }));
vi.mock('./hooks/useTreinoListController', () => ({
  useTreinoListController: (_d: unknown, abrir: (t: unknown) => void) => {
    estado.abrir = abrir;
    return { treinos: [], reload: vi.fn() };
  },
}));
vi.mock('./hooks/useTreinoDetailController', () => ({ useTreinoDetailController: () => ({}) }));
vi.mock('./hooks/useImportarTreinoController', () => ({ useImportarTreinoController: () => ({}) }));
vi.mock('./screens/TreinoListScreen', () => ({ TreinoListScreen: () => createElement('Lista') }));
vi.mock('./screens/ImportarTreinoScreen', () => ({ ImportarTreinoScreen: () => createElement('Importar') }));
vi.mock('./screens/TreinoDetailScreen', () => ({
  TreinoDetailScreen: () => {
    useAndroidBack(estado.salvarEVoltar);
    return createElement('Detalhe');
  },
}));

const dependencies = { list: {}, detail: {}, plano: {} } as TreinoFeatureDependencies;
const arvore = (abaAtiva: boolean) => createElement(TabActivityContext.Provider, { value: abaAtiva },
  createElement(TreinoFeature, { dependencies, onGoToSessao: vi.fn() }));
const voltar = async () => {
  let consumiu = false;
  await act(async () => { consumiu = [...estado.ouvintes].reverse().some((ouvinte) => ouvinte()); });
  return consumiu;
};

describe('TreinoFeature — voltar do Android no detalhe do treino', () => {
  let r: ReactTestRenderer;
  beforeEach(async () => {
    estado.ouvintes = [];
    estado.salvarEVoltar.mockClear();
    await act(async () => { r = TestRenderer.create(arvore(true)); });
    await act(async () => { estado.abrir!({ id: 't1', name: 'A' }); });
  });

  it('a tela do detalhe (que salva antes de sair) responde primeiro, inclusive ao voltar para a aba', async () => {
    expect(await voltar()).toBe(true);
    expect(estado.salvarEVoltar).toHaveBeenCalledTimes(1);
    expect(r.root.findAll((n) => n.type === ('Detalhe' as never))).toHaveLength(1);

    await act(async () => { r.update(arvore(false)); });
    await act(async () => { r.update(arvore(true)); });
    await voltar();
    expect(estado.salvarEVoltar).toHaveBeenCalledTimes(2);
    expect(r.root.findAll((n) => n.type === ('Detalhe' as never))).toHaveLength(1);
  });

  it('com a aba escondida, não consome o voltar nem fecha o detalhe', async () => {
    await act(async () => { r.update(arvore(false)); });

    expect(await voltar()).toBe(false);
    expect(r.root.findAll((n) => n.type === ('Detalhe' as never))).toHaveLength(1);
  });
});

it('com o editor do plano aberto, quem decide é a tela do editor: o plano não fecha por baixo dela', async () => {
  estado.ouvintes = [];
  const fecharEditor = vi.fn();
  const perguntar = vi.fn();
  function Editor() {
    useFecharComVoltar(true, perguntar);
    return null;
  }
  const useCiclo = () => ({ resumo: null, editorAberto: true, abrirEditor: vi.fn(), fecharEditor, renderEditor: () => createElement(Editor) });
  await act(async () => {
    TestRenderer.create(createElement(VoltarContext.Provider, { value: criarPilhaDeVoltar() },
      createElement(TreinoFeature, { dependencies, onGoToSessao: vi.fn(), useCiclo })));
  });

  expect(await voltar()).toBe(true);
  expect(perguntar).toHaveBeenCalledTimes(1);
  expect(fecharEditor).not.toHaveBeenCalled();
});
