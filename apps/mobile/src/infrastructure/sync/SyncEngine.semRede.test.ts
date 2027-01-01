import { expect, it, vi } from 'vitest';

import { SyncEngine } from './SyncEngine';

it('a falta de rede do fetch do Expo (um Error, não TypeError) tenta de novo e desiste em silêncio', async () => {
  const sync = vi.fn(async () => { throw new Error('fetch failed: Unable to resolve host "api.exemplo"'); });
  const repo = () => ({ getDirty: vi.fn(async () => []), applyServerRows: vi.fn(async () => undefined) });
  const storage = { getItem: vi.fn(async () => null), setItem: vi.fn(async () => undefined) };
  const engine = new SyncEngine(
    { sync }, storage, repo(), repo(), repo(), repo(), repo(), repo(), repo(), repo(), repo(), undefined, { attempts: 3, baseDelayMs: 0 },
  );

  await expect(engine.run()).resolves.toBeUndefined();
  expect(sync).toHaveBeenCalledTimes(3);
  expect(storage.setItem).not.toHaveBeenCalled();
});
