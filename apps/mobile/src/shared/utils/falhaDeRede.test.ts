import { describe, expect, it } from 'vitest';

import { falhaDeRede } from './falhaDeRede';

/** O erro que o `fetch` do Expo lança no aparelho (expo/src/winter/fetch/FetchErrors.ts): não é um TypeError. */
class FetchError extends Error {
  constructor(mensagem: string) {
    super(`fetch failed: ${mensagem}`);
  }
}

describe('falhaDeRede', () => {
  it('reconhece a falta de rede do fetch do Expo e do React Native', () => {
    expect(falhaDeRede(new FetchError('Unable to resolve host "api.exemplo"'))).toBe(true);
    expect(falhaDeRede(new TypeError('Network request failed'))).toBe(true);
  });

  it('um pedido cancelado não é falta de rede', () => {
    expect(falhaDeRede(Object.assign(new Error('Aborted'), { name: 'AbortError' }))).toBe(false);
  });

  it('não confunde defeito do app nem recusa da API com falta de rede', () => {
    expect(falhaDeRede(new Error('database is locked'))).toBe(false);
    expect(falhaDeRede(new Error('O texto fetch failed: no meio não conta'))).toBe(false);
    expect(falhaDeRede(Object.assign(new Error('403'), { status: 403 }))).toBe(false);
    expect(falhaDeRede('fetch failed: texto solto')).toBe(false);
    expect(falhaDeRede(null)).toBe(false);
  });
});
