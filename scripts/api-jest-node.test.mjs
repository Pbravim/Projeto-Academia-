// Diagnóstico do Node afetado pelo bug do libuv no Windows (#124): `node --test scripts/api-jest-node.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { CRASH_NATIVO_WINDOWS, executarJest, nodeComCrashTcpWindows } from './api-jest-lib.mjs';

test('reconhece o Node 24 anterior ao 24.16 no Windows como afetado', () => {
  assert.equal(nodeComCrashTcpWindows({ platform: 'win32', version: 'v24.15.0' }), true);
  assert.equal(nodeComCrashTcpWindows({ platform: 'win32', version: 'v24.0.0' }), true);
});

test('não acusa o Node corrigido nem outras plataformas', () => {
  assert.equal(nodeComCrashTcpWindows({ platform: 'win32', version: 'v24.16.0' }), false);
  assert.equal(nodeComCrashTcpWindows({ platform: 'win32', version: 'v24.24.0' }), false);
  assert.equal(nodeComCrashTcpWindows({ platform: 'win32', version: 'v26.13.0' }), false);
  assert.equal(nodeComCrashTcpWindows({ platform: 'linux', version: 'v24.15.0' }), false);
});

function rodar(node) {
  const avisos = [];
  let n = 0;
  const spawn = () => ({ status: n++ === 0 ? CRASH_NATIVO_WINDOWS : 0, error: undefined });
  executarJest({ execPath: 'node', jestBin: 'jest.js', argv: [], spawn, avisar: (m) => avisos.push(m), node });
  return avisos;
}

test('no Node afetado, o aviso do crash aponta a causa e a atualização', () => {
  const [aviso] = rodar({ platform: 'win32', version: 'v24.15.0' });
  assert.match(aviso, /libuv/);
  assert.match(aviso, /24\.16/);
  assert.match(aviso, /v24\.15\.0/);
});

test('no Node corrigido, o aviso do crash não culpa o libuv', () => {
  const [aviso] = rodar({ platform: 'win32', version: 'v24.24.0' });
  assert.match(aviso, /0xC0000409/);
  assert.doesNotMatch(aviso, /libuv/);
});
