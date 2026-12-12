/**
 * Lógica do runner `api-jest.mjs`, separada para teste (`node --test scripts/api-jest.test.mjs`).
 *
 * #124: no Windows, o Node 24 anterior ao 24.16 cai com o fail-fast nativo
 * 0xC0000409, sem saída de teste (o Git Bash mostra 127). A causa é o libuv 1.51.0:
 * a cada `uv_tcp_connect` (cada requisição do supertest), `RtlGetVersion` recebe um
 * OSVERSIONINFOW sem `dwOSVersionInfoSize` e pode escrever além dele, sobre o cookie
 * /GS do quadro (libuv #5106, corrigido no #5107; ver libuv #5394). O Node 24.16+
 * traz a correção. Não é falha de teste: o runner avisa e repete uma vez. Se repetir,
 * o crash é devolvido como está.
 */
import { spawnSync } from 'node:child_process';

/** STATUS_STACK_BUFFER_OVERRUN, como o `spawnSync` o devolve no Windows. */
export const CRASH_NATIVO_WINDOWS = 0xc0000409;
const TENTATIVAS = 2;

/** Node que traz o libuv 1.51.0 sem a correção do `RtlGetVersion` no Windows (24.0 a 24.15). */
export function nodeComCrashTcpWindows({ platform, version }) {
  const [major, minor] = version.replace(/^v/, '').split('.').map(Number);
  return platform === 'win32' && major === 24 && minor < 16;
}

function avisoDoCrash(node, repete) {
  const causa = nodeComCrashTcpWindows(node)
    ? ` O ${node.version} tem o bug do libuv 1.51.0 no connect TCP do Windows; atualize para o Node 24.16 ou mais novo.`
    : '';
  return `api-jest: o Node caiu com o crash nativo 0xC0000409 (#124), não por falha de teste.${causa}${repete ? ' Repetindo uma vez.' : ''}`;
}

export function executarJest({
  execPath, jestBin, argv, spawn = spawnSync, avisar = console.error,
  node = { platform: process.platform, version: process.version },
}) {
  for (let tentativa = 1; ; tentativa++) {
    const result = spawn(execPath, ['--experimental-vm-modules', jestBin, ...argv], { stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.status !== CRASH_NATIVO_WINDOWS) return result.status ?? 1;
    const repete = tentativa < TENTATIVAS;
    avisar(avisoDoCrash(node, repete));
    if (!repete) return result.status;
  }
}
