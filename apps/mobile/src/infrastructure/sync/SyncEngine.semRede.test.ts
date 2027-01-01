import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, it, vi } from 'vitest';

import { SyncEngine } from './SyncEngine';

const montar = (sync: () => Promise<never>) => {
  const repo = () => ({ getDirty: vi.fn(async () => []), applyServerRows: vi.fn(async () => undefined) });
  const storage = { getItem: vi.fn(async () => null), setItem: vi.fn(async () => undefined) };
  const engine = new SyncEngine(
    { sync }, storage, repo(), repo(), repo(), repo(), repo(), repo(), repo(), repo(), repo(), undefined, { attempts: 3, baseDelayMs: 0 },
  );
  return { engine, storage };
};

it('sem rede (o erro do fetch do Expo), tenta de novo, não lança e informa que não sincronizou', async () => {
  const sync = vi.fn(async () => { throw new Error('fetch failed: Unable to resolve host "api.exemplo"'); });
  const { engine, storage } = montar(sync);

  await expect(engine.run()).resolves.toBe('sem-rede');
  expect(sync).toHaveBeenCalledTimes(3);
  expect(storage.setItem).not.toHaveBeenCalled();
});

it('o app repassa essa resposta ao serviço de backup, que é quem a tela consulta', () => {
  const fonte = readFileSync(join(__dirname, '../../bootstrap/mobileDependencies.ts'), 'utf8');
  expect(fonte.match(/^.*syncEngine\.run\(\).*$/gm)?.map((linha) => linha.trim())).toEqual(['return await syncEngine.run();']);
});
