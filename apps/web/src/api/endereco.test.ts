import { describe, expect, it } from 'vitest';

import { conferirEnderecoDaApi } from './endereco';

describe('conferirEnderecoDaApi', () => {
  it.each(['/api/v1', '/academia/api/v1', 'https://api.academia.test/api/v1'])('aceita %s', (url) => {
    expect(conferirEnderecoDaApi(url)).toEqual({});
  });

  it.each([undefined, '', ' '])('sem valor só avisa: o painel usa /api/v1 no próprio domínio', (url) => {
    const resultado = conferirEnderecoDaApi(url);
    expect(resultado.erro).toBeUndefined();
    expect(resultado.aviso).toContain('VITE_API_URL');
  });

  it.each([
    'http://api.academia.test/api/v1', 'https://localhost:3000/api/v1', 'https://127.0.0.1/api/v1', 'https://[::1]/api/v1',
    'https://PREENCHER-DOMINIO-DA-API.invalid/api/v1', 'https://api.academia.test', 'https://api.academia.test/api/v1/',
    'api.academia.test/api/v1', '//api.academia.test/api/v1', '/api/v1/', 'https://api.academia.test/api/v1?x=1',
  ])('recusa %s', (url) => {
    expect(conferirEnderecoDaApi(url).erro).toContain('VITE_API_URL');
  });
});
