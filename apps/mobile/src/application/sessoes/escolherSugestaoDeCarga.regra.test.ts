import { describe, expect, it } from 'vitest';

import { escolherSugestaoDeCarga } from './escolherSugestaoDeCarga';

const progressao = { cargaSugerida: 42.5, motivo: 'meta atingida' };
const daProgressao = { origem: 'progressao', sugestao: progressao };

describe('escolherSugestaoDeCarga — bloco com regra sem sugestão (#315)', () => {
  it.each(['dupla', 'linear', 'deload'] as const)('%s com histórico não lido: não sugere +2,5 kg', (regra) => {
    expect(escolherSugestaoDeCarga(null, progressao, { regra, temSessaoAnterior: null })).toBeNull();
  });

  it.each(['dupla', 'linear', 'deload'] as const)('%s com sessão anterior e sem sugestão do bloco: nada', (regra) => {
    expect(escolherSugestaoDeCarga(null, progressao, { regra, temSessaoAnterior: true })).toBeNull();
  });

  it('deload sem sessão anterior: nada', () => {
    expect(escolherSugestaoDeCarga(null, progressao, { regra: 'deload', temSessaoAnterior: false })).toBeNull();
  });

  it.each(['dupla', 'linear'] as const)('%s sem sessão anterior: mantém a de +2,5 kg', (regra) => {
    expect(escolherSugestaoDeCarga(null, progressao, { regra, temSessaoAnterior: false })).toEqual(daProgressao);
  });

  it.each([null, 'livre'] as const)('regra %s: mantém a de +2,5 kg', (regra) => {
    expect(escolherSugestaoDeCarga(null, progressao, { regra, temSessaoAnterior: null })).toEqual(daProgressao);
  });
});
