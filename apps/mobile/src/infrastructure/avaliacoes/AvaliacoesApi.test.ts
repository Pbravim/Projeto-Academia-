import { describe, expect, it, vi } from 'vitest';

import { AvaliacoesApi } from './AvaliacoesApi';

describe('AvaliacoesApi.publicar', () => {
  it.each([[undefined, '/publicar'], [7, '/publicar?versaoDoRascunho=7']])('com a versão %s', async (versao, fim) => {
    const buscar = vi.fn().mockResolvedValue(new Response('{}'));
    await new AvaliacoesApi('http://api', async () => 't', buscar).publicar('v', 'a', versao);
    expect(buscar.mock.calls[0][0]).toBe(`http://api/avaliacoes/vinculos/v/a${fim}`);
  });
});
