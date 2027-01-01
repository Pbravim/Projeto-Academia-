import { describe, expect, it, vi } from 'vitest';

import { dark, light } from './theme';

vi.mock('react-native', () => ({ useColorScheme: () => 'light' }));
vi.mock('../../bootstrap/databaseClient', () => ({ databaseClient: { getSetting: vi.fn(), setSetting: vi.fn() } }));

function luminancia(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const canal = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return canal <= 0.03928 ? canal / 12.92 : ((canal + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contraste(a: string, b: string) {
  const [maior, menor] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (maior + 0.05) / (menor + 0.05);
}

describe('bolha da própria pessoa na conversa', () => {
  it.each([['claro', light], ['escuro', dark]])('mantém o texto legível no tema %s', (_nome, c) => {
    expect(contraste(c.bolhaPropriaTexto, c.bolhaPropria)).toBeGreaterThanOrEqual(4.5);
  });

  it('é mais calma que o destaque no tema escuro', () => {
    expect(luminancia(dark.bolhaPropria)).toBeLessThan(luminancia(dark.accent) * 0.8);
  });

  it.each([['claro', light], ['escuro', dark]])('lê os textos de apoio e o erro em cartão no tema %s', (_nome, c) => {
    expect(contraste(c.textSecondary, c.card)).toBeGreaterThanOrEqual(4.5);
    expect(contraste(c.textSecondary, c.background)).toBeGreaterThanOrEqual(4.5);
    expect(contraste(c.textSecondary, c.cardAlt)).toBeGreaterThanOrEqual(4.5);
    expect(contraste(c.error, c.card)).toBeGreaterThanOrEqual(4.5);
  });
});
