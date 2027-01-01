import { describe, expect, it } from 'vitest';

import { envioDaFicha, type FichaRecebida, periodoDaFicha, resumoDaFicha, seloDaFicha, usoDaFicha } from './fichaRecebida';
import { prescricaoText } from './prescricaoText';

const texto = prescricaoText['pt-BR'];
const hoje = new Date('2027-01-10T12:00:00Z');
const ficha: FichaRecebida = {
  id: 'f', vinculoId: 'v', autor: { id: 'p', nome: 'Marina' }, aluno: { id: 'a', nome: 'Rafa' }, nome: 'Treino A', versao: 1,
  publicadaEm: '2027-01-05T15:00:00Z',
  exercicios: [
    { id: 'supino', nome: 'Supino', tipo: 'reps_load', recomendacao: { series: 4 } },
    { id: 'crucifixo', nome: 'Crucifixo', tipo: 'reps_load', recomendacao: { series: 3 } },
  ],
};
const periodo = (campos: Partial<FichaRecebida>) => periodoDaFicha({ ...ficha, ...campos }, 'pt-BR', texto, hoje);

describe('ficha recebida', () => {
  it('escreve o período conforme as datas que existem', () => {
    expect(periodo({})).toBe('');
    expect(periodo({ vigenciaInicio: '2027-01-05', vigenciaFim: '2027-02-01' })).toBe('De 05/01 a 01/02');
    expect(periodo({ vigenciaInicio: '2027-01-05' })).toBe('A partir de 05/01');
    expect(periodo({ vigenciaFim: '2027-02-01' })).toBe('Até 01/02');
    expect(periodo({ vigenciaInicio: '2026-12-20', vigenciaFim: '2027-02-01' })).toBe('De 20/12/2026 a 01/02/2027');
    expect(periodo({ vigenciaInicio: 'sem data' })).toBe('');
  });

  it('resume grupos, exercícios e séries, e omite as séries incompletas', () => {
    expect(resumoDaFicha(ficha, ['Peito', 'Triceps'], 'pt-BR', texto)).toBe('Peito, Tríceps · 2 exercícios · 7 séries');
    const semSeries = { ...ficha, exercicios: [{ ...ficha.exercicios[0], recomendacao: undefined }] };
    expect(resumoDaFicha(semSeries, [], 'pt-BR', texto)).toBe('1 exercício');
  });

  it('diz quando e por quem foi enviada ou atualizada', () => {
    expect(envioDaFicha(ficha, 'pt-BR', texto)).toBe('Enviada em 05/01/2027 por Marina');
    expect(envioDaFicha({ ...ficha, versao: 2 }, 'pt-BR', texto)).toBe('Atualizada em 05/01/2027 por Marina');
  });

  it('só destaca a novidade que ainda não foi aberta', () => {
    expect(seloDaFicha(ficha, true, texto)).toBe('Ficha nova');
    expect(seloDaFicha({ ...ficha, versao: 2 }, true, texto)).toBe('Ficha atualizada');
    expect(seloDaFicha({ ...ficha, versao: 2 }, false, texto)).toBe('');
    expect(seloDaFicha({ ...ficha, arquivada: true }, true, texto)).toBe('Ficha arquivada');
    expect(seloDaFicha({ ...ficha, arquivada: true, retiradaEm: ficha.publicadaEm }, false, texto)).toBe('Ficha retirada');
  });

  it('mostra o uso só com o que o aparelho sabe', () => {
    expect(usoDaFicha(undefined, 'pt-BR', texto)).toBe('');
    expect(usoDaFicha({ grupos: [], ultimoTreino: '2027-01-08T10:00:00Z', noPlano: true }, 'pt-BR', texto))
      .toBe('Último treino: 08/01/2027 · No seu plano da semana');
  });
});
