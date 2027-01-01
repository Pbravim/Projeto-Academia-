import { describe, expect, it, vi } from 'vitest';

import { dark, light } from './theme';

/** #273 B9: texto de exemplo dos campos dava 3,3:1 no claro; branco sobre o vermelho dava 3,2:1 no escuro. */

vi.mock('react-native', () => ({ useColorScheme: () => 'light' }));
vi.mock('../../bootstrap/databaseClient', () => ({ databaseClient: { getSetting: vi.fn(), setSetting: vi.fn() } }));

const luminancia = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contraste = (a: string, b: string) => {
  const [maior, menor] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (maior + 0.05) / (menor + 0.05);
};

describe.each([['claro', light], ['escuro', dark]])('contraste no tema %s', (_nome, tema) => {
  it.each(['inputBg', 'card', 'background'] as const)('texto de exemplo sobre %s: pelo menos 4,5:1', (superficie) => {
    expect(contraste(tema.inputPlaceholder, tema[superficie])).toBeGreaterThanOrEqual(4.5);
  });

  it('texto de exemplo continua mais apagado que o texto digitado', () => {
    expect(contraste(tema.inputPlaceholder, tema.inputBg)).toBeLessThan(contraste(tema.inputText, tema.inputBg) / 2);
  });

  it('texto sobre o botão vermelho: pelo menos 4,5:1', () => {
    expect(contraste(tema.errorText, tema.error)).toBeGreaterThanOrEqual(4.5);
  });
});
