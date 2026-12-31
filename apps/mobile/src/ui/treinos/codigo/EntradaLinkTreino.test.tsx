import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { EntradaLinkTreino } from './EntradaLinkTreino';

const linking = vi.hoisted(() => ({
  inicial: null as string | null,
  ouvinte: null as ((e: { url: string }) => void) | null,
  remover: vi.fn(),
}));

vi.mock('react-native', () => ({
  Linking: {
    addEventListener: (_e: string, ouvinte: (e: { url: string }) => void) => {
      linking.ouvinte = ouvinte;
      return { remove: linking.remover };
    },
    getInitialURL: async () => linking.inicial,
  },
}));

describe('EntradaLinkTreino', () => {
  it('entrega o link que abriu o app e os seguintes, ignorando os de outra coisa', async () => {
    linking.inicial = 'academia://treino#codigo=abcd-ef23';
    const onLink = vi.fn();
    let r!: ReactTestRenderer;
    await act(async () => { r = TestRenderer.create(<EntradaLinkTreino onLink={onLink} />); });

    await act(async () => { linking.ouvinte!({ url: 'academia://convite#token=1' }); });
    await act(async () => { linking.ouvinte!({ url: 'academia://treino#codigo=ABCDEF23' }); });

    expect(onLink.mock.calls).toEqual([[{ codigo: 'ABCDEF23', id: 1 }], [{ codigo: 'ABCDEF23', id: 2 }]]);
    await act(async () => { r.unmount(); });
    expect(linking.remover).toHaveBeenCalled();
  });
});
