import { describe, expect, it } from 'vitest';

import type { RegistroPesoPrimitives } from '../../../domain/peso/entities/RegistroPeso';

import { buildPesoResumoViewModel } from './buildPesoResumoViewModel';

const hoje = new Date(2026, 4, 8, 15);
const registro = (id: string, dia: number, pesoKg: number): RegistroPesoPrimitives =>
  ({ id, pesoKg, dataRegistro: new Date(2026, 4, dia, 8).toISOString(), observacao: null });

describe('buildPesoResumoViewModel', () => {
  it('sem registro: tudo nulo, nada vira zero', () => {
    expect(buildPesoResumoViewModel([], hoje)).toEqual({ pesoAtual: null, mediaMovel: null, variacao: null });
  });

  it('peso atual é o registro mais novo; média e variação vêm do período padrão de 30 dias', () => {
    const resumo = buildPesoResumoViewModel([registro('c', 8, 79), registro('b', 6, 80), registro('a', 4, 81)], hoje, 'pt-BR');
    expect(resumo).toEqual({
      pesoAtual: '79 kg',
      mediaMovel: '80,0 kg',
      variacao: { kg: '-2,0 kg', percentual: '-2,5%', aumentou: false },
    });
  });

  it('um registro só: há peso atual, sem média móvel nem variação', () => {
    expect(buildPesoResumoViewModel([registro('a', 8, 80.5)], hoje, 'en-US'))
      .toEqual({ pesoAtual: '80.5 kg', mediaMovel: null, variacao: null });
  });
});
