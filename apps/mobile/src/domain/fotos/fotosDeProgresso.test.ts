import { describe, expect, it } from 'vitest';

import { diaDe, diaValido, instanteDoDia, lerNomeDoArquivo, nomeDoArquivo, POSES } from './fotosDeProgresso';

describe('fotos de progresso: nome do arquivo', () => {
  it('ida e volta para cada pose', () => {
    for (const pose of POSES) {
      const nome = nomeDoArquivo('2026-12-30', pose, 1767100000000);
      expect(lerNomeDoArquivo(nome)).toEqual({ data: '2026-12-30', pose, carimbo: 1767100000000 });
    }
  });

  it('carimbo negativo ou fracionado vira inteiro não negativo', () => {
    expect(nomeDoArquivo('2026-12-30', 'frente', -5)).toBe('2026-12-30_frente_0.jpg');
    expect(nomeDoArquivo('2026-12-30', 'frente', 12.9)).toBe('2026-12-30_frente_12.jpg');
  });

  it.each([
    'foto.jpg',
    '2026-12-30_frente.jpg',
    '2026-12-30_perfil_1.jpg',
    '2026-12-30_frente_1.png',
    '2026-02-30_frente_1.jpg',
    '2026-13-01_costas_1.jpg',
    'x2026-12-30_frente_1.jpg',
    '2026-12-30_frente_1.jpg.tmp',
  ])('ignora %s', (nome) => {
    expect(lerNomeDoArquivo(nome)).toBeNull();
  });
});

describe('fotos de progresso: dia', () => {
  it('valida o calendário, inclusive ano bissexto', () => {
    expect(diaValido('2028-02-29')).toBe(true);
    expect(diaValido('2027-02-29')).toBe(false);
    expect(diaValido('2026-1-5')).toBe(false);
    expect(diaValido('')).toBe(false);
  });

  it('usa o dia local do instante, com zeros à esquerda', () => {
    expect(diaDe(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(diaDe(new Date(2026, 11, 30, 0, 1))).toBe('2026-12-30');
  });

  it('o instante do dia volta ao mesmo dia', () => {
    for (const dia of ['2026-01-01', '2026-03-08', '2026-11-01', '2026-12-31']) {
      expect(diaDe(instanteDoDia(dia))).toBe(dia);
    }
  });
});
