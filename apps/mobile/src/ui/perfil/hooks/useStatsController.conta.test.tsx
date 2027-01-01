import { describe, expect, it, vi } from 'vitest';

import { act, renderHook } from '../../../test/renderHook';

import { useStatsController } from './useStatsController';

async function flush() {
  for (let i = 0; i < 3; i += 1) await act(async () => { await Promise.resolve(); });
}

describe('useStatsController — troca de conta', () => {
  it('relê os números quando a conta muda, sem sair da aba, e para de ouvir ao desmontar', async () => {
    const daContaA = { totalSessoes: 10 };
    const daContaB = { totalSessoes: 2 };
    const getDashboardStats = { execute: vi.fn().mockResolvedValueOnce(daContaA).mockResolvedValue(daContaB) };
    let avisar = () => {};
    const cancelar = vi.fn();
    const aoMudarConta = vi.fn((ouvinte: () => void) => { avisar = ouvinte; return cancelar; });

    const { result, unmount } = await renderHook(() => useStatsController(getDashboardStats as never, aoMudarConta));
    await flush();
    expect(result.current.stats).toEqual(daContaA);

    await act(async () => { avisar(); });
    await flush();
    expect(getDashboardStats.execute).toHaveBeenCalledTimes(2);
    expect(result.current.stats).toEqual(daContaB);

    await act(async () => { unmount(); });
    expect(cancelar).toHaveBeenCalledTimes(1);
  });
});
