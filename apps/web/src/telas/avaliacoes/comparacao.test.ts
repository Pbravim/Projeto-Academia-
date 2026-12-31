// Os casos de medidas e de fotos são os de `apps/mobile/src/ui/avaliacoes/comparacaoAvaliacoes.test.ts`.
import type { Avaliacao } from '@academia/contracts';
import { describe, expect, it } from 'vitest';

import { compararAvaliacoes, fotosPorPose, nomeDaMedida } from './medidasComparadas';

const base: Avaliacao = { id: 'a', vinculoId: 'v', data: '2026-11-01', publicadaEm: '2026-11-01T10:00:00Z', revisao: 1 };

describe('compararAvaliacoes', () => {
  const antes: Avaliacao = {
    ...base, pesoKg: 70, alturaCm: 175, gordura: { percentual: 18.2, protocolo: 'jp7' }, composicao: { dobrasMm: { peito: 12, coxa: 20 } },
    circunferencias: [{ nome: 'Cintura', valorCm: 82 }, { nome: 'Braço', valorCm: 34 }],
  };
  const depois: Avaliacao = {
    ...base, id: 'b', data: '2026-12-01', pesoKg: 72.35, gordura: { percentual: 16.1, protocolo: 'jp7' }, composicao: { dobrasMm: { peito: 10, abdomen: 22 } },
    circunferencias: [{ nome: ' cintura ', valorCm: 80 }, { nome: 'Coxa', valorCm: 58 }],
  };

  it('junta as medidas das duas, com a diferença só onde as duas têm valor', () => {
    expect(compararAvaliacoes(antes, depois)).toEqual([
      { chave: 'peso', medida: { tipo: 'peso' }, unidade: 'kg', antes: 70, depois: 72.35, diferenca: 2.35 },
      { chave: 'altura', medida: { tipo: 'altura' }, unidade: 'cm', antes: 175 },
      { chave: 'gordura', medida: { tipo: 'gordura' }, unidade: '%', antes: 18.2, depois: 16.1, diferenca: -2.1 },
      { chave: 'dobra:peito', medida: { tipo: 'dobra', dobra: 'peito' }, unidade: 'mm', antes: 12, depois: 10, diferenca: -2 },
      { chave: 'dobra:abdomen', medida: { tipo: 'dobra', dobra: 'abdomen' }, unidade: 'mm', depois: 22 },
      { chave: 'dobra:coxa', medida: { tipo: 'dobra', dobra: 'coxa' }, unidade: 'mm', antes: 20 },
      { chave: 'circunferencia:cintura', medida: { tipo: 'circunferencia', nome: 'Cintura' }, unidade: 'cm', antes: 82, depois: 80, diferenca: -2 },
      { chave: 'circunferencia:braço', medida: { tipo: 'circunferencia', nome: 'Braço' }, unidade: 'cm', antes: 34 },
      { chave: 'circunferencia:coxa', medida: { tipo: 'circunferencia', nome: 'Coxa' }, unidade: 'cm', depois: 58 },
    ]);
    expect(compararAvaliacoes(antes, depois).map(nomeDaMedida).slice(2, 4)).toEqual(['Gordura corporal', 'Dobra: peito']);
  });

  it('sem nenhuma medida não há linhas', () => {
    expect(compararAvaliacoes(base, base)).toEqual([]);
  });

  it('fotos: a primeira de cada pose em cada avaliação; fotos sem pose ficam de fora', () => {
    const foto = (id: string, pose?: 'frente' | 'costas' | 'ladoDireito' | 'ladoEsquerdo') => ({ id, tipo: 'image/jpeg' as const, tamanho: 1, ...(pose ? { pose } : {}) });
    const a = { ...base, fotos: [foto('a0'), foto('a1', 'frente'), foto('a2', 'frente'), foto('a3', 'costas')] };
    const b = { ...base, id: 'b', fotos: [foto('b1', 'frente'), foto('b2', 'ladoEsquerdo')] };
    expect(fotosPorPose(a, b)).toEqual([
      { pose: 'frente', antes: foto('a1', 'frente'), depois: foto('b1', 'frente') },
      { pose: 'costas', antes: foto('a3', 'costas'), depois: undefined },
      { pose: 'ladoEsquerdo', antes: undefined, depois: foto('b2', 'ladoEsquerdo') },
    ]);
    expect(fotosPorPose(base, base)).toEqual([]);
  });
});

describe('achados da revisão na comparação', () => {
  const com = (circunferencias: { nome: string; valorCm: number }[], id = 'a'): Avaliacao => ({ ...base, id, circunferencias });

  it('7: diferença que arredonda para zero não vira "-0"', () => {
    const [linha] = compararAvaliacoes({ ...base, pesoKg: 70.001 }, { ...base, pesoKg: 70 });
    expect(Object.is(linha.diferenca, 0)).toBe(true);
  });

  it('8: acento composto e separado são o mesmo nome; repetido é avisado', () => {
    const composto = 'Bra\u00e7o';
    const separado = 'brac\u0327o';
    expect(compararAvaliacoes(com([{ nome: composto, valorCm: 30 }]), com([{ nome: ` ${separado} `, valorCm: 31 }], 'b')))
      .toMatchObject([{ antes: 30, depois: 31, diferenca: 1 }]);
    const [linha] = compararAvaliacoes(com([{ nome: 'Coxa', valorCm: 50 }, { nome: 'coxa ', valorCm: 55 }]), com([{ nome: 'Coxa', valorCm: 52 }], 'b'));
    expect(linha).toMatchObject({ antes: 50, repetida: true });
  });
});
