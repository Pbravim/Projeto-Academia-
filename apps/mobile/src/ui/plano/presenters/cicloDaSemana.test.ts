import { describe, expect, it } from 'vitest';

import { type BlocoPlano, type Plano, posicaoNoPlano } from '../../../domain/plano/entities/Plano';

import { cicloDaSemana } from './cicloDaSemana';

const t = (chave: string, params?: Record<string, string | number>) => (params ? `${chave}:${JSON.stringify(params)}` : chave);
const bloco = (over: Partial<BlocoPlano>): BlocoPlano => ({ id: 'b', nome: 'Bloco', ordem: 1, objetivo: 'livre', semanas: null, regra: 'livre', ...over });
const ciclo = (plano: Plano, hoje: string) => cicloDaSemana(plano, posicaoNoPlano(plano, new Date(`${hoje}T12:00:00`)), t, 'pt-BR');

const periodizado: Plano = {
  id: 'p', nome: 'Ciclo', dataInicio: '2026-12-07', blocoAplicadoId: 'acc',
  blocos: [
    bloco({ id: 'acc', nome: 'Acumulação', ordem: 1, objetivo: 'hipertrofia', semanas: 4, regra: 'dupla' }),
    bloco({ id: 'del', nome: 'Deload', ordem: 2, objetivo: 'deload', semanas: 1, regra: 'deload' }),
  ],
};

describe('cicloDaSemana', () => {
  it('quem treina sem periodizar não tem ciclo', () => {
    const continuo: Plano = { id: 'p', nome: 'Meu plano', dataInicio: null, blocoAplicadoId: 'b', blocos: [bloco({})] };
    expect(ciclo(continuo, '2026-12-29')).toBeNull();
    expect(cicloDaSemana(null, null, t, 'pt-BR')).toBeNull();
  });

  it('no meio do ciclo: semana do bloco, objetivo, regra e quanto do ciclo já passou', () => {
    expect(ciclo(periodizado, '2026-12-15')).toEqual({
      titulo: 'plano.sessao.semana:{"semana":2,"total":4}',
      bloco: 'Acumulação',
      detalhe: 'plano.editor.objetivo.hipertrofia · plano.editor.regra.dupla',
      linha: 'plano.ciclo.semana:{"semana":2,"total":4,"bloco":"Acumulação"}',
      progresso: 2 / 5,
      rodape: 'plano.sessao.semanaDoCiclo:{"semana":2,"total":5}',
    });
  });

  it('na última semana a barra chega ao fim', () => {
    const deload = ciclo(periodizado, '2027-01-05');
    expect(deload).toMatchObject({ bloco: 'Deload', progresso: 1, titulo: 'plano.sessao.semana:{"semana":1,"total":1}' });
  });

  it('bloco com regra livre mostra só o objetivo', () => {
    const plano: Plano = { ...periodizado, blocos: [bloco({ id: 'a', nome: 'Base', objetivo: 'forca', semanas: 3 })] };
    expect(ciclo(plano, '2026-12-08')?.detalhe).toBe('plano.editor.objetivo.forca');
  });

  it('último bloco sem fim: sem total, sem barra', () => {
    const plano: Plano = {
      ...periodizado,
      blocos: [bloco({ id: 'a', nome: 'Base', ordem: 1, semanas: 2 }), bloco({ id: 'm', nome: 'Manutenção', ordem: 2 })],
    };
    expect(ciclo(plano, '2026-12-29')).toMatchObject({
      titulo: 'plano.sessao.semanaSemFim:{"semana":2}', bloco: 'Manutenção', progresso: null, rodape: null,
    });
  });

  it('antes do início e depois do fim: só a linha do ciclo, sem barra', () => {
    expect(ciclo(periodizado, '2026-12-01')).toMatchObject({ progresso: null, rodape: null, bloco: 'Acumulação' });
    const encerrado = ciclo(periodizado, '2027-03-01');
    expect(encerrado).toMatchObject({ progresso: null, rodape: null, titulo: 'plano.ciclo.encerrado:{"bloco":"Deload"}' });
  });
});
