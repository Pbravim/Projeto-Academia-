/**
 * Lógica do runner `api-jest.mjs`, separada para teste (`node --test scripts/api-jest.test.mjs`).
 *
 * #124: no Windows, o Node 24 com vm-modules às vezes cai nos primeiros segundos
 * com o fail-fast nativo 0xC0000409, sem saída de teste (o Git Bash mostra 127).
 * Não é falha de teste: o runner avisa e repete uma vez. Se repetir, o crash é
 * devolvido como está.
 */
import { spawnSync } from 'node:child_process';

/** STATUS_STACK_BUFFER_OVERRUN, como o `spawnSync` o devolve no Windows. */
export const CRASH_NATIVO_WINDOWS = 0xc0000409;
const TENTATIVAS = 2;

export function executarJest({ execPath, jestBin, argv, spawn = spawnSync, avisar = console.error }) {
  for (let tentativa = 1; ; tentativa++) {
    const result = spawn(execPath, ['--experimental-vm-modules', jestBin, ...argv], { stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.status !== CRASH_NATIVO_WINDOWS) return result.status ?? 1;
    const repete = tentativa < TENTATIVAS;
    avisar(`api-jest: o Node caiu com o crash nativo 0xC0000409 (#124), não por falha de teste.${repete ? ' Repetindo uma vez.' : ''}`);
    if (!repete) return result.status;
  }
}
