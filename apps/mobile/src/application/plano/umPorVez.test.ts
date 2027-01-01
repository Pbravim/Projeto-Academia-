import { describe, expect, it } from 'vitest';

import { umPorVez } from './umPorVez';

describe('umPorVez', () => {
  it('pedidos feitos durante uma rodada viram uma única rodada extra, sem paralelismo', async () => {
    const liberar: (() => void)[] = [];
    let juntas = 0;
    let maximo = 0;
    const pedir = umPorVez(async () => {
      maximo = Math.max(maximo, ++juntas);
      await new Promise<void>((resolve) => { liberar.push(resolve); });
      juntas -= 1;
    });
    pedir(); pedir(); pedir();
    expect(liberar).toHaveLength(1);
    liberar[0]();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(liberar).toHaveLength(2);
    liberar[1]();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(liberar).toHaveLength(2);
    expect(maximo).toBe(1);
    pedir();
    expect(liberar).toHaveLength(3);
  });

  it('uma falha não trava os pedidos seguintes', async () => {
    let chamadas = 0;
    const pedir = umPorVez(async () => { chamadas += 1; throw new Error('falhou'); });
    pedir();
    await new Promise((resolve) => setTimeout(resolve, 0));
    pedir();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(chamadas).toBe(2);
  });
});
