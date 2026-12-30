import { describe, expect, it } from 'vitest';

import { act, renderHook } from '../../../test/renderHook';

import { useContaConectada } from './useContaConectada';

function sessaoFalsa(inicial: boolean) {
  let autenticada = inicial;
  const ouvintes = new Set<() => void>();
  return {
    isAuthenticated: () => autenticada,
    subscribe: (l: () => void) => { ouvintes.add(l); return () => { ouvintes.delete(l); }; },
    mudar(valor: boolean) { autenticada = valor; ouvintes.forEach((l) => l()); },
    ouvintes,
  };
}

describe('useContaConectada', () => {
  it('sem sessão configurada não há o que avisar', async () => {
    const { result } = await renderHook(() => useContaConectada(undefined));
    expect(result.current).toBeNull();
  });

  it('reflete a sessão sem conta e acompanha o login', async () => {
    const sessao = sessaoFalsa(false);
    const { result } = await renderHook(() => useContaConectada(sessao));
    expect(result.current).toBe(false);

    await act(async () => { sessao.mudar(true); });
    expect(result.current).toBe(true);
  });

  it('acompanha a reidratação tardia e o logout, e para de ouvir ao desmontar', async () => {
    const sessao = sessaoFalsa(true);
    const { result, unmount } = await renderHook(() => useContaConectada(sessao));
    expect(result.current).toBe(true);

    await act(async () => { sessao.mudar(false); });
    expect(result.current).toBe(false);

    await unmount();
    expect(sessao.ouvintes.size).toBe(0);
  });

  it('sessão sem subscribe ainda informa o estado atual', async () => {
    const { result } = await renderHook(() => useContaConectada({ isAuthenticated: () => false }));
    expect(result.current).toBe(false);
  });
});
