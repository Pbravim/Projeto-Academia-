import { describe, expect, it, vi } from 'vitest';

import { dark, light } from './theme';

vi.mock('react-native', () => ({ useColorScheme: () => 'light' }));
vi.mock('../../bootstrap/databaseClient', () => ({
  databaseClient: {
    getSetting: vi.fn().mockResolvedValue(null),
    setSetting: vi.fn().mockResolvedValue(undefined),
  },
}));

// WCAG 2.x contrast ratio (relative luminance sRGB) — ver
// https://www.w3.org/TR/WCAG21/#contrast-minimum
function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

function contrast(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

const AA_SMALL_TEXT = 4.5;

describe.each([
  ['light', light],
  ['dark', dark],
])('accentInk — contraste WCAG AA (%s)', (_name, theme) => {
  it.each([
    ['background', theme.background],
    ['card', theme.card],
    ['cardAlt', theme.cardAlt],
    ['accentLight', theme.accentLight],
  ])('accentInk sobre %s tem contraste ≥4.5:1', (_surfaceName, surface) => {
    expect(contrast(theme.accentInk, surface)).toBeGreaterThanOrEqual(AA_SMALL_TEXT);
  });
});

// Refs #67 — texto/ícone de botão primário: `accentText` sobre `accent`.
describe.each([
  ['light', light],
  ['dark', dark],
])('accentText — contraste WCAG AA sobre accent (%s)', (_name, theme) => {
  it('accentText sobre accent tem contraste ≥4.5:1', () => {
    expect(contrast(theme.accentText, theme.accent)).toBeGreaterThanOrEqual(AA_SMALL_TEXT);
  });
});

describe('mutação — accentText branco no light deve falhar contra accent', () => {
  it('branco puro NÃO passa 4.5:1 sobre accent claro (prova que o teste detecta regressão)', () => {
    expect(contrast('#ffffff', light.accent)).toBeLessThan(AA_SMALL_TEXT);
  });
});

// Refs #140 — aba ativa da barra inferior: texto e ícone em `tabTextActive`
// sobre o fundo `tabActive`.
describe.each([
  ['light', light],
  ['dark', dark],
])('tabTextActive — contraste WCAG AA sobre tabActive (%s)', (_name, theme) => {
  it('tabTextActive sobre tabActive tem contraste ≥4.5:1', () => {
    expect(contrast(theme.tabTextActive, theme.tabActive)).toBeGreaterThanOrEqual(AA_SMALL_TEXT);
  });

  it('branco puro NÃO passa 4.5:1 sobre tabActive (prova que o teste detecta regressão)', () => {
    expect(contrast('#ffffff', theme.tabActive)).toBeLessThan(AA_SMALL_TEXT);
  });
});

// Refs #140 — texto direto sobre a barra escura (saudação do topo): `tabBarText`
// sobre `tabBar`. Separado de `tabTextActive`, que agora é tinta escura.
describe.each([
  ['light', light],
  ['dark', dark],
])('tabBarText — contraste WCAG AA sobre tabBar (%s)', (_name, theme) => {
  it('tabBarText sobre tabBar tem contraste ≥4.5:1', () => {
    expect(contrast(theme.tabBarText, theme.tabBar)).toBeGreaterThanOrEqual(AA_SMALL_TEXT);
  });

  it('tabTextActive NÃO serve sobre tabBar (prova que os dois papéis precisam de tokens distintos)', () => {
    expect(contrast(theme.tabTextActive, theme.tabBar)).toBeLessThan(AA_SMALL_TEXT);
  });
});

describe('mutação — accentInk = accent no light deve falhar contra card', () => {
  it('accent puro NÃO passa 4.5:1 sobre card (prova que o teste detecta regressão)', () => {
    expect(contrast(light.accent, light.card)).toBeLessThan(AA_SMALL_TEXT);
  });
});
