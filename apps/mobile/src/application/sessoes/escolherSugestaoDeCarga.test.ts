import { describe, expect, it } from 'vitest';

import { escolherSugestaoDeCarga } from './escolherSugestaoDeCarga';

const bloco = { tipo: 'repetir' as const, cargaKg: 40, repeticoes: 8, cargaAnteriorKg: 40 };
const progressao = { cargaSugerida: 42.5, motivo: 'meta atingida' };

describe('escolherSugestaoDeCarga (#315)', () => {
  it('com sugestão do bloco e de +2,5 kg, vale só a do bloco', () => {
    expect(escolherSugestaoDeCarga(bloco, progressao)).toEqual({ origem: 'bloco', sugestao: bloco });
  });

  it('sem sugestão do bloco, vale a de +2,5 kg', () => {
    expect(escolherSugestaoDeCarga(null, progressao)).toEqual({ origem: 'progressao', sugestao: progressao });
  });

  it('só o bloco', () => {
    expect(escolherSugestaoDeCarga(bloco, null)).toEqual({ origem: 'bloco', sugestao: bloco });
  });

  it('nenhuma', () => {
    expect(escolherSugestaoDeCarga(null, null)).toBeNull();
  });
});
