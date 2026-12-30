import { describe, expect, it } from 'vitest';

import { proximaCarga, sugerirPeloBloco } from './sugestaoDoBloco';

// Mesma escala do seletor: 0…20 de 1 em 1 e de 2,5 em 2,5; depois de 2,5 em 2,5.
const CARGAS = [...new Set([
  ...Array.from({ length: 21 }, (_, kg) => kg),
  ...Array.from({ length: 81 }, (_, i) => i * 2.5),
])].sort((a, b) => a - b);

const series = (cargaKg: number, ...reps: number[]) => reps.map((repeticoes) => ({ cargaKg, repeticoes }));
const faixa = (repeticoes: number | null, repeticoesMax: number | null = null) => ({ repeticoes, repeticoesMax });

describe('próxima carga', () => {
  it('sobe 1 kg até 20 kg e 2,5 kg daí em diante', () => {
    expect(proximaCarga(12, CARGAS)).toBe(13);
    expect(proximaCarga(19, CARGAS)).toBe(20);
    expect(proximaCarga(20, CARGAS)).toBe(22.5);
    expect(proximaCarga(60, CARGAS)).toBe(62.5);
  });

  it('carga quebrada cai na primeira do seletor que alcança o passo', () => {
    expect(proximaCarga(12.5, CARGAS)).toBe(14);
    expect(proximaCarga(21, CARGAS)).toBe(25);
  });

  it('acima do fim do seletor, continua somando', () => {
    expect(proximaCarga(200, CARGAS)).toBe(202.5);
  });
});

describe('dupla progressão', () => {
  it('todas as séries no teto: sobe a carga e volta ao piso', () => {
    expect(sugerirPeloBloco('dupla', series(20, 12, 12, 12), faixa(8, 12), CARGAS))
      .toEqual({ tipo: 'subir-carga', cargaKg: 22.5, repeticoes: 8, cargaAnteriorKg: 20 });
  });

  it('uma série abaixo do teto: mesma carga, uma repetição a mais que a pior série', () => {
    expect(sugerirPeloBloco('dupla', series(20, 12, 11, 9), faixa(8, 12), CARGAS))
      .toEqual({ tipo: 'subir-reps', cargaKg: 20, repeticoes: 10, cargaAnteriorKg: 20 });
  });

  it('abaixo do piso: a meta é o piso; nunca passa do teto', () => {
    expect(sugerirPeloBloco('dupla', series(20, 5, 5), faixa(8, 12), CARGAS)).toMatchObject({ tipo: 'subir-reps', repeticoes: 8 });
    expect(sugerirPeloBloco('dupla', series(20, 11, 11), faixa(8, 12), CARGAS)).toMatchObject({ tipo: 'subir-reps', repeticoes: 12 });
  });

  it('ficha sem faixa: bateu o número, sobe a carga; não bateu, busca o número', () => {
    expect(sugerirPeloBloco('dupla', series(10, 10, 10), faixa(10), CARGAS)).toMatchObject({ tipo: 'subir-carga', cargaKg: 11, repeticoes: 10 });
    expect(sugerirPeloBloco('dupla', series(10, 10, 8), faixa(10), CARGAS)).toMatchObject({ tipo: 'subir-reps', cargaKg: 10, repeticoes: 10 });
  });

  it('teto menor ou igual ao piso é tratado como número único', () => {
    expect(sugerirPeloBloco('dupla', series(10, 10, 10), faixa(10, 8), CARGAS)).toMatchObject({ tipo: 'subir-carga' });
  });

  it('só as séries na carga de trabalho contam; as mais leves ficam de fora', () => {
    const comAquecimento = [...series(10, 15), ...series(30, 12, 12)];
    expect(sugerirPeloBloco('dupla', comAquecimento, faixa(8, 12), CARGAS))
      .toEqual({ tipo: 'subir-carga', cargaKg: 32.5, repeticoes: 8, cargaAnteriorKg: 30 });
  });
});

describe('progressão linear', () => {
  it('bateu a meta em todas: sobe a carga com as mesmas repetições', () => {
    expect(sugerirPeloBloco('linear', series(60, 5, 5, 5), faixa(5), CARGAS))
      .toEqual({ tipo: 'subir-carga', cargaKg: 62.5, repeticoes: 5, cargaAnteriorKg: 60 });
  });

  it('faltou repetição: repete a carga', () => {
    expect(sugerirPeloBloco('linear', series(60, 5, 4, 3), faixa(5), CARGAS))
      .toEqual({ tipo: 'repetir', cargaKg: 60, repeticoes: 5, cargaAnteriorKg: 60 });
  });

  it('com faixa, a meta é o piso', () => {
    expect(sugerirPeloBloco('linear', series(60, 6, 6), faixa(6, 8), CARGAS)).toMatchObject({ tipo: 'subir-carga', repeticoes: 6 });
  });
});

describe('deload', () => {
  it('cerca de 60% da carga, arredondada para baixo no seletor, com as repetições da ficha', () => {
    expect(sugerirPeloBloco('deload', series(50, 10, 10), faixa(8, 12), CARGAS))
      .toEqual({ tipo: 'deload', cargaKg: 30, repeticoes: 8, cargaAnteriorKg: 50 });
    expect(sugerirPeloBloco('deload', series(42.5, 10), faixa(10), CARGAS)).toMatchObject({ cargaKg: 25 });
    expect(sugerirPeloBloco('deload', series(12, 10), faixa(10), CARGAS)).toMatchObject({ cargaKg: 7 });
  });

  it('carga tão baixa que 60% dá zero: sem sugestão', () => {
    expect(sugerirPeloBloco('deload', series(1, 10), faixa(10), CARGAS)).toBeNull();
  });
});

describe('quando não há sugestão', () => {
  it('bloco livre', () => {
    expect(sugerirPeloBloco('livre', series(20, 12), faixa(8, 12), CARGAS)).toBeNull();
  });

  it('sem sessão anterior', () => {
    expect(sugerirPeloBloco('dupla', null, faixa(8, 12), CARGAS)).toBeNull();
    expect(sugerirPeloBloco('dupla', [], faixa(8, 12), CARGAS)).toBeNull();
  });

  it('exercício feito sem carga', () => {
    expect(sugerirPeloBloco('dupla', series(0, 12, 12), faixa(8, 12), CARGAS)).toBeNull();
  });
});

describe('ficha sem repetições', () => {
  it('parte do que foi feito na última sessão', () => {
    expect(sugerirPeloBloco('linear', series(40, 8, 7), faixa(null), CARGAS))
      .toEqual({ tipo: 'subir-carga', cargaKg: 42.5, repeticoes: 7, cargaAnteriorKg: 40 });
    expect(sugerirPeloBloco('deload', series(40, 8, 7), faixa(null), CARGAS)).toMatchObject({ cargaKg: 22.5, repeticoes: 7 });
  });
});
