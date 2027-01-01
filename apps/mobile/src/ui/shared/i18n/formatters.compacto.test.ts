import { describe, expect, it } from 'vitest';

import { formatKgCompacto, formatVolumeCompacto } from './formatters';

describe('formatKgCompacto', () => {
  it('usa vírgula decimal em pt-BR, como no restante do app', () => {
    expect(formatKgCompacto(84.9, 'pt-BR')).toBe('84,9 kg');
  });

  it('usa ponto decimal em en-US', () => {
    expect(formatKgCompacto(84.9, 'en-US')).toBe('84.9 kg');
  });

  it('não mostra casa decimal em valor inteiro', () => {
    expect(formatKgCompacto(85, 'pt-BR')).toBe('85 kg');
  });

  it('arredonda para uma casa', () => {
    expect(formatKgCompacto(84.94, 'pt-BR')).toBe('84,9 kg');
  });
});

describe('formatVolumeCompacto', () => {
  it('separa o número da unidade com espaço', () => {
    expect(formatVolumeCompacto(152, 'pt-BR')).toBe('152 kg');
  });

  it('passa para toneladas a partir de 1000 kg, com vírgula em pt-BR', () => {
    expect(formatVolumeCompacto(1500, 'pt-BR')).toBe('1,5 t');
  });

  it('usa ponto nas toneladas em en-US', () => {
    expect(formatVolumeCompacto(1500, 'en-US')).toBe('1.5 t');
  });
});
