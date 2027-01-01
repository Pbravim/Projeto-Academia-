import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { dark, light } from './theme';

vi.mock('react-native', () => ({ useColorScheme: () => 'dark' }));
vi.mock('../../bootstrap/databaseClient', () => ({ databaseClient: {} }));

const UI = join(__dirname, '..');
const telas = (readdirSync(UI, { recursive: true }) as string[])
  .filter((arquivo) => arquivo.endsWith('.tsx') && !arquivo.includes('.test.'))
  .map((arquivo) => ({ arquivo, codigo: readFileSync(join(UI, arquivo), 'utf8') }));

function luminancia(cor: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(cor.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contraste(a: string, b: string) {
  const [claro, escuro] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (claro + 0.05) / (escuro + 0.05);
}

describe('opção selecionada no tema escuro', () => {
  it('a cor do topo (`hero`) quase some sobre o cartão; o laranja se destaca e o texto sobre ele é legível', () => {
    expect(contraste(dark.hero, dark.card)).toBeLessThan(1.5);
    expect(contraste(dark.accent, dark.card)).toBeGreaterThan(3);
    for (const tema of [dark, light]) expect(contraste(tema.accentText, tema.accent)).toBeGreaterThan(4.5);
  });

  it('nenhuma tela usa `hero` como fundo do que está selecionado', () => {
    const comHero = telas.flatMap(({ arquivo, codigo }) =>
      [...codigo.matchAll(/^\s*(\w*(?:Active|Ativ[oa]|Selected|Selecionad[oa]))\s*:\s*\{[^}]*backgroundColor: c\.hero\b/gm)]
        .map((achado) => `${arquivo}: ${achado[1]}`));
    expect(comHero).toEqual([]);
  });

  it('o cartão de Configurações usa a superfície neutra dos outros cartões', () => {
    const perfil = telas.find(({ arquivo }) => arquivo.endsWith('PerfilScreen.tsx'))!;
    expect(perfil.codigo).not.toContain('c.accentLight');
  });
});
