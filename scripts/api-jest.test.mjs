// Testes do lançador do jest da API: `node --test scripts/api-jest.test.mjs` (#124).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { CRASH_NATIVO_WINDOWS, executarJest } from './api-jest-lib.mjs';

function spawnFalso(statuses) {
  const chamadas = [];
  const spawn = (cmd, args, opts) => {
    chamadas.push({ cmd, args, opts });
    return { status: statuses[chamadas.length - 1], error: undefined };
  };
  return { spawn, chamadas };
}

const base = { execPath: 'node', jestBin: 'jest.js', argv: ['--config', 'x.json'] };

test('repassa o status do jest quando ele termina normalmente', () => {
  const avisos = [];
  const { spawn, chamadas } = spawnFalso([1]);
  assert.equal(executarJest({ ...base, spawn, avisar: (m) => avisos.push(m) }), 1);
  assert.equal(chamadas.length, 1);
  assert.deepEqual(chamadas[0].args, ['--experimental-vm-modules', 'jest.js', '--config', 'x.json']);
  assert.deepEqual(avisos, []);
});

test('repete uma vez quando o node cai com o crash nativo 0xC0000409', () => {
  const avisos = [];
  const { spawn, chamadas } = spawnFalso([CRASH_NATIVO_WINDOWS, 0]);
  assert.equal(executarJest({ ...base, spawn, avisar: (m) => avisos.push(m) }), 0);
  assert.equal(chamadas.length, 2);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /0xC0000409/);
});

test('não repete mais de uma vez e devolve o crash se ele se repetir', () => {
  const avisos = [];
  const { spawn, chamadas } = spawnFalso([CRASH_NATIVO_WINDOWS, CRASH_NATIVO_WINDOWS, 0]);
  assert.equal(executarJest({ ...base, spawn, avisar: (m) => avisos.push(m) }), CRASH_NATIVO_WINDOWS);
  assert.equal(chamadas.length, 2);
  assert.equal(avisos.length, 2);
});

test('sem status (processo morto por sinal) devolve 1', () => {
  const { spawn } = spawnFalso([null]);
  assert.equal(executarJest({ ...base, spawn, avisar: () => {} }), 1);
});

test('erro ao iniciar o processo é lançado', () => {
  const spawn = () => ({ status: null, error: new Error('ENOENT') });
  assert.throws(() => executarJest({ ...base, spawn, avisar: () => {} }), /ENOENT/);
});
