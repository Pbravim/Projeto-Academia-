import { createElement } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { TreinoFeature, type TreinoFeatureDependencies } from './TreinoFeature';

vi.mock('react-native', () => ({ BackHandler: { addEventListener: () => ({ remove: () => {} }) } }));
vi.mock('./hooks/usePlanoController', () => ({ usePlanoController: () => ({ reload: vi.fn() }) }));
const lista = vi.hoisted(() => ({ reload: vi.fn() }));
vi.mock('./hooks/useTreinoListController', () => ({ useTreinoListController: () => ({ treinos: [], reload: lista.reload }) }));
vi.mock('./hooks/useTreinoDetailController', () => ({ useTreinoDetailController: () => ({}) }));
vi.mock('./hooks/useImportarTreinoController', () => ({
  useImportarTreinoController: () => ({ analisarDocumento: vi.fn() }),
}));
vi.mock('./screens/TreinoListScreen', () => ({
  TreinoListScreen: (props: { onImportar: () => void }) => createElement('Lista', props),
}));
vi.mock('./screens/TreinoDetailScreen', () => ({ TreinoDetailScreen: () => createElement('Detalhe') }));
vi.mock('./screens/ImportarTreinoScreen', () => ({
  ImportarTreinoScreen: (props: { onCancelar: () => void; campoCodigo?: React.ReactNode }) =>
    createElement('Importar', props, props.campoCodigo),
}));

const codigos = {
  campo: (_onDocumento: unknown, codigoInicial?: string) => createElement('Campo', { codigoInicial }),
  compartilhar: () => null,
};
const dependencies = { list: {}, detail: {}, plano: {} } as TreinoFeatureDependencies;

describe('TreinoFeature — link de treino', () => {
  it('abre a importação com o código, consome o link e não o repete ao importar de novo', async () => {
    const consumir = vi.fn();
    const props = { dependencies, onGoToSessao: vi.fn(), codigos, consumirLinkDeTreino: consumir };
    let r!: ReactTestRenderer;
    await act(async () => {
      r = TestRenderer.create(createElement(TreinoFeature, { ...props, linkDeTreino: { codigo: 'ABCDEF23', id: 1 } }));
    });

    expect(r.root.find((n) => n.type === 'Campo').props.codigoInicial).toBe('ABCDEF23');
    expect(consumir).toHaveBeenCalledTimes(1);

    await act(async () => { r.update(createElement(TreinoFeature, props)); });
    await act(async () => { r.root.find((n) => n.type === 'Importar').props.onCancelar(); });
    await act(async () => { r.root.find((n) => n.type === 'Lista').props.onImportar(); });

    expect(r.root.find((n) => n.type === 'Campo').props.codigoInicial).toBeUndefined();
  });
});
