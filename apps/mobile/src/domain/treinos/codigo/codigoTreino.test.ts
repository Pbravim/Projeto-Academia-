import { describe, expect, it } from 'vitest';

import { codigoDoLink, formatarCodigo, linkDoCodigo, normalizarCodigo } from './codigoTreino';

describe('codigoTreino', () => {
  it('aceita minúsculas, espaços e hífens', () => {
    expect(normalizarCodigo(' abcd-ef 23 ')).toBe('ABCDEF23');
  });

  it.each(['', 'ABCD', 'ABCDEF234', 'ABCDEF20', 'ABCDEF2I', 'ABCDEF2L', 'ABCDEF2O', 'ABCD/F23'])('recusa %j', (texto) => {
    expect(normalizarCodigo(texto)).toBeNull();
  });

  it('agrupa em XXXX-XXXX e monta um link que leva só o código', () => {
    expect(formatarCodigo('ABCDEF23')).toBe('ABCD-EF23');
    expect(linkDoCodigo('ABCDEF23')).toBe('academia://treino#codigo=ABCDEF23');
    expect(codigoDoLink(linkDoCodigo('ABCDEF23'))).toBe('ABCDEF23');
  });

  it('ignora links de outra coisa e devolve o código malformado para o campo mostrar', () => {
    expect(codigoDoLink(null)).toBeNull();
    expect(codigoDoLink('academia://convite#token=abc')).toBeNull();
    expect(codigoDoLink('https://exemplo/treino#codigo=ABCDEF23')).toBeNull();
    expect(codigoDoLink('academia://treino#codigo=')).toBeNull();
    expect(codigoDoLink('academia://treino#codigo=ABC')).toBe('ABC');
    expect(codigoDoLink(`academia://treino#codigo=${'x'.repeat(50)}`)).toHaveLength(20);
  });
});

describe('codigoDoLink — variações aceitas', () => {
  it.each([
    'academia://treino/#codigo=ABCDEF23',
    'ACADEMIA://treino#codigo=ABCDEF23',
    'Academia://treino#codigo=abcd-ef23&x=1',
  ])('%s', (url) => {
    expect(codigoDoLink(url)).toBe('ABCDEF23');
  });

  it.each([
    'academia://treino/outro#codigo=ABCDEF23',
    'academia://treinos#codigo=ABCDEF23',
    'academia://convite/treino#codigo=ABCDEF23',
    'outro://treino#codigo=ABCDEF23',
  ])('recusa %s', (url) => {
    expect(codigoDoLink(url)).toBeNull();
  });
});
