import { afterEach, describe, expect, it, vi } from 'vitest';

import { qualquerSinal } from './sinais';

describe('qualquerSinal', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it.each([true, false])('aborta quando um dos sinais aborta (AbortSignal.any disponível: %s)', (disponivel) => {
    if (!disponivel) vi.spyOn(AbortSignal as unknown as { any: unknown }, 'any', 'get').mockReturnValue(undefined);
    const a = new AbortController();
    const b = new AbortController();
    const junto = qualquerSinal([a.signal, b.signal]);
    expect(junto.aborted).toBe(false);
    b.abort(new Error('fechou'));
    expect(junto.aborted).toBe(true);
    expect((junto.reason as Error).message).toBe('fechou');
  });

  it('sem AbortSignal.any, sinal que já chegou abortado aborta na hora', () => {
    vi.spyOn(AbortSignal as unknown as { any: unknown }, 'any', 'get').mockReturnValue(undefined);
    const a = new AbortController();
    a.abort(new Error('antes'));
    expect(qualquerSinal([new AbortController().signal, a.signal]).aborted).toBe(true);
  });
});
