import type { ExercicioDePrescricao, PrescricaoRecebida, PropostaAlteracaoIa } from '@academia/contracts';

import { recomendacaoCompativel, recomendacoesPorExercicio, validarGrupos } from '../prescricoes/prescricao-recomendacoes';

import { conteudoComProposta } from './avaliacao-treino-ia.service';

const base = { numero: 1, prescricaoId: 'ficha', nomeFicha: 'Treino A', justificativa: 'x', estado: 'pendente' as const };
const ex = (id: string, recomendacao?: ExercicioDePrescricao['recomendacao'], tipo: ExercicioDePrescricao['tipo'] = 'reps_load'): ExercicioDePrescricao =>
  ({ id, nome: id, tipo, ...(recomendacao ? { recomendacao } : {}) });
const ficha = (exercicios: ExercicioDePrescricao[]): PrescricaoRecebida => ({
  id: 'ficha', vinculoId: 'v', versao: 1, publicadaEm: '2026-12-30T10:00:00.000Z', nome: 'Treino A',
  autor: { id: 'p', nome: 'Personal' }, aluno: { id: 'a', nome: 'Aluno' }, exercicios,
});
const alvo = (id: string, tipo: ExercicioDePrescricao['tipo'] = 'reps_load') => ({ id, nome: id, tipo });

/** Aplica a proposta e passa o resultado pelas mesmas regras da publicação: o que sai daqui precisa ser publicável. */
function aplicar(exercicios: ExercicioDePrescricao[], proposta: Omit<PropostaAlteracaoIa, keyof typeof base>, tipos: Record<string, ExercicioDePrescricao['tipo']> = {}) {
  const conteudo = conteudoComProposta(ficha(exercicios), { ...base, ...proposta });
  const porId = recomendacoesPorExercicio(conteudo);
  validarGrupos(conteudo.exercicioIds.map((id) => porId.get(id)?.grupo as number | undefined));
  const tipoDe = (id: string) => tipos[id] ?? exercicios.find((e) => e.id === id)?.tipo ?? 'reps_load';
  for (const id of conteudo.exercicioIds) recomendacaoCompativel(tipoDe(id), porId.get(id));
  return Object.fromEntries(conteudo.exercicioIds.map((id) => [id, porId.get(id)]));
}

describe('proposta da IA em ficha com método, faixa e grupo', () => {
  const biSet = () => [
    ex('supino', { series: 3, repeticoes: 8, repeticoesMax: 12, metodo: 'drop_set', grupo: 1 }),
    ex('crucifixo', { series: 3, repeticoes: 12, grupo: 1 }),
    ex('prancha', { duracaoSegundos: 30 }, 'hold'),
  ];

  it('ajustar troca os números e mantém método, grupo e o teto que ainda vale', () => {
    const depois = aplicar(biSet(), { tipo: 'ajustar', exercicio: alvo('supino'), recomendacao: { series: 4, repeticoes: 10, cargaKg: 50 } });
    expect(depois.supino).toEqual({ series: 4, repeticoes: 10, cargaKg: 50, repeticoesMax: 12, metodo: 'drop_set', grupo: 1 });
    expect(depois.crucifixo).toEqual({ series: 3, repeticoes: 12, grupo: 1 });
  });

  it.each([
    ['as repetições propostas alcançam o teto', { series: 4, repeticoes: 12 }],
    ['as repetições propostas passam do teto', { repeticoes: 15 }],
    ['a proposta não traz repetições', { series: 5 }],
  ])('ajustar tira o teto da faixa quando %s', (_nome, recomendacao) => {
    const depois = aplicar(biSet(), { tipo: 'ajustar', exercicio: alvo('supino'), recomendacao });
    expect(depois.supino).toEqual({ ...recomendacao, metodo: 'drop_set', grupo: 1 });
  });

  it('ajustar sem recomendação deixa só o que é do personal', () => {
    const depois = aplicar(biSet(), { tipo: 'ajustar', exercicio: alvo('supino') });
    expect(depois.supino).toEqual({ metodo: 'drop_set', grupo: 1 });
  });

  it('substituir mantém o exercício novo no bi-set; método só se couber no tipo novo', () => {
    const comCarga = aplicar(biSet(), { tipo: 'substituir', exercicio: alvo('supino'), novoExercicio: alvo('supino-inclinado'), recomendacao: { series: 3, repeticoes: 10 } });
    expect(comCarga['supino-inclinado']).toEqual({ series: 3, repeticoes: 10, repeticoesMax: 12, metodo: 'drop_set', grupo: 1 });

    const semCarga = aplicar(biSet(), { tipo: 'substituir', exercicio: alvo('supino'), novoExercicio: alvo('flexao', 'reps_only'), recomendacao: { repeticoes: 20 } },
      { flexao: 'reps_only' });
    expect(semCarga.flexao).toEqual({ repeticoes: 20, grupo: 1 });

    const porTempo = aplicar(biSet(), { tipo: 'substituir', exercicio: alvo('supino'), novoExercicio: alvo('ponte', 'hold'), recomendacao: { duracaoSegundos: 40 } },
      { ponte: 'hold' });
    expect(porTempo.ponte).toEqual({ duracaoSegundos: 40, grupo: 1 });
  });

  it('rest-pause continua valendo em exercício só de repetições', () => {
    const depois = aplicar([ex('barra', { metodo: 'rest_pause', repeticoes: 6 }, 'reps_only')],
      { tipo: 'substituir', exercicio: alvo('barra', 'reps_only'), novoExercicio: alvo('flexao', 'reps_only') }, { flexao: 'reps_only' });
    expect(depois.flexao).toEqual({ metodo: 'rest_pause' });
  });

  it('remover um dos dois do bi-set solta o outro em vez de travar a aprovação', () => {
    const depois = aplicar(biSet(), { tipo: 'remover', exercicio: alvo('crucifixo') });
    expect(depois).toEqual({ supino: { series: 3, repeticoes: 8, repeticoesMax: 12, metodo: 'drop_set' }, prancha: { duracaoSegundos: 30 } });
  });

  it('remover de um tri-set mantém os outros dois juntos; exercício que só tinha o grupo fica sem recomendação', () => {
    const triSet = [ex('a', { grupo: 2 }), ex('b', { grupo: 2 }), ex('c', { grupo: 2 }), ex('d', { grupo: 3 }), ex('e', { grupo: 3 })];
    expect(aplicar(triSet, { tipo: 'remover', exercicio: alvo('a') })).toEqual({ b: { grupo: 2 }, c: { grupo: 2 }, d: { grupo: 3 }, e: { grupo: 3 } });
    const conteudo = conteudoComProposta(ficha(triSet), { ...base, tipo: 'remover', exercicio: alvo('d') });
    expect(conteudo.recomendacoes).toEqual([{ exercicioId: 'a', grupo: 2 }, { exercicioId: 'b', grupo: 2 }, { exercicioId: 'c', grupo: 2 }]);
  });

  it('adicionar não mexe nos grupos da ficha', () => {
    const depois = aplicar(biSet(), { tipo: 'adicionar', novoExercicio: alvo('remada'), recomendacao: { series: 3 } });
    expect([depois.supino?.grupo, depois.crucifixo?.grupo, depois.remada]).toEqual([1, 1, { series: 3 }]);
  });
});
