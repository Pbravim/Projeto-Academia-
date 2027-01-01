import { describe, expect, it, vi } from 'vitest';

import { criarSituacaoDoPersonal } from './SituacaoDoPersonal';

const esperar = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

describe('situação do personal: repetição da consulta', () => {
  it('repete a consulta enquanto há tela aberta, respeita o intervalo e para quando a última fecha', async () => {
    let agora = 0;
    let repetir: (() => void) | undefined;
    const parar = vi.fn(() => { repetir = undefined; });
    const vinculos = vi.fn(async () => []);
    const fonte = criarSituacaoDoPersonal({
      contaAtual: () => 'conta', aoMudarConta: () => () => undefined, vinculos, temFichas: async () => false,
      guardado: { ler: async () => null, gravar: async () => undefined },
      repetir: (consultar) => { repetir = consultar; return parar; },
    }, 30_000, () => agora);

    const fecharPrimeira = fonte.acompanhar(() => undefined);
    const fecharSegunda = fonte.acompanhar(() => undefined);
    await esperar();
    expect(vinculos).toHaveBeenCalledTimes(1);

    repetir?.();
    await esperar();
    expect(vinculos).toHaveBeenCalledTimes(1);

    agora = 31_000;
    repetir?.();
    await esperar();
    expect(vinculos).toHaveBeenCalledTimes(2);

    fecharPrimeira();
    expect(parar).not.toHaveBeenCalled();
    fecharSegunda();
    expect(parar).toHaveBeenCalledTimes(1);
  });
});
