import { perguntasValidas, PropostaIaInvalidaError, propostaValida } from './proposta-treino-ia';
import type { ExercicioDoCatalogoIa, PropostaTreinoGerada } from './provedor-ia-treino';

const catalogo: ExercicioDoCatalogoIa[] = [
  { id: 'supino', nome: 'Supino reto', tipo: 'reps_load', grupoMuscular: 'peito', equipamento: 'barra' },
  { id: 'flexao', nome: 'Flexão', tipo: 'reps_only', grupoMuscular: 'peito' },
  { id: 'prancha', nome: 'Prancha', tipo: 'hold', grupoMuscular: 'core' },
  { id: 'esteira', nome: 'Esteira', tipo: 'cardio', grupoMuscular: 'cardio' },
  { id: 'meu', nome: 'Exercício do personal', tipo: 'reps_load', grupoMuscular: 'costas', proprio: true },
];
const dias = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'] as const;
const fichaA = { nome: ' Treino A ', exercicios: [{ exercicioId: 'supino', series: 4, repeticoes: 10, cargaKg: 42.5, descansoSegundos: 90 }] };
const fichaB = { nome: 'Treino B', exercicios: [{ exercicioId: 'prancha', series: 3, duracaoSegundos: 45 }] };
const semana = (fichas: (number | null)[]) => dias.map((dia, posicao) => ({ dia, ficha: fichas[posicao] }));
const invalida = (tipo: 'ficha' | 'conjunto', gerada: unknown) =>
  expect(() => propostaValida(tipo, gerada as PropostaTreinoGerada, catalogo)).toThrow(PropostaIaInvalidaError);

describe('propostaValida', () => {
  it('converte a ficha gerada na forma do editor de prescrição, com nome e tipo vindos do catálogo', () => {
    expect(propostaValida('ficha', { resumo: ' Foco em peito. ', fichas: [fichaA] }, catalogo)).toEqual({
      resumo: 'Foco em peito.',
      fichas: [{ nome: 'Treino A', exercicios: [{
        id: 'supino', nome: 'Supino reto', tipo: 'reps_load', recomendacao: { series: 4, repeticoes: 10, cargaKg: 42.5, descansoSegundos: 90 },
      }] }],
    });
  });

  it('marca o exercício próprio do personal e omite a recomendação vazia', () => {
    const { fichas } = propostaValida('ficha', { fichas: [{ nome: 'A', exercicios: [{ exercicioId: 'meu' }, { exercicioId: 'flexao', repeticoes: 12 }] }] }, catalogo);
    expect(fichas[0].exercicios).toEqual([
      { id: 'meu', nome: 'Exercício do personal', tipo: 'reps_load', proprio: true },
      { id: 'flexao', nome: 'Flexão', tipo: 'reps_only', recomendacao: { repeticoes: 12 } },
    ]);
  });

  it('a ficha isolada nunca leva plano, mesmo que a IA mande um', () => {
    expect(propostaValida('ficha', { fichas: [fichaA], plano: semana([0, null, null, null, null, null, null]) }, catalogo)).not.toHaveProperty('plano');
  });

  it('o conjunto leva as fichas e os sete dias do plano, na ordem da semana', () => {
    const plano = [...semana([0, null, 1, null, 0, null, null])].reverse();
    const proposta = propostaValida('conjunto', { fichas: [fichaA, fichaB], plano }, catalogo);
    expect(proposta.fichas.map(({ nome }) => nome)).toEqual(['Treino A', 'Treino B']);
    expect(proposta.plano).toEqual(semana([0, null, 1, null, 0, null, null]));
  });

  it.each([
    ['sem fichas', 'ficha', { fichas: [] }],
    ['resposta que não é proposta', 'ficha', null],
    ['mais de uma ficha no pedido de ficha isolada', 'ficha', { fichas: [fichaA, fichaB] }],
    ['mais de sete fichas no conjunto', 'conjunto', { fichas: Array.from({ length: 8 }, () => fichaA), plano: semana([0, 1, 2, 3, 4, 5, 6]) }],
    ['ficha sem nome', 'ficha', { fichas: [{ ...fichaA, nome: '  ' }] }],
    ['nome da ficha acima de 120 caracteres', 'ficha', { fichas: [{ ...fichaA, nome: 'a'.repeat(121) }] }],
    ['ficha sem exercício', 'ficha', { fichas: [{ nome: 'A', exercicios: [] }] }],
    ['ficha sem lista de exercícios', 'ficha', { fichas: [{ nome: 'A' }] }],
    ['mais de 50 exercícios', 'ficha', { fichas: [{ nome: 'A', exercicios: Array.from({ length: 51 }, () => ({ exercicioId: 'supino' })) }] }],
    ['exercício fora do catálogo do personal', 'ficha', { fichas: [{ nome: 'A', exercicios: [{ exercicioId: 'de-outra-conta' }] }] }],
    ['exercício repetido na ficha', 'ficha', { fichas: [{ nome: 'A', exercicios: [{ exercicioId: 'supino' }, { exercicioId: 'supino' }] }] }],
    ['série zero', 'ficha', { fichas: [{ nome: 'A', exercicios: [{ exercicioId: 'supino', series: 0 }] }] }],
    ['repetição fracionária', 'ficha', { fichas: [{ nome: 'A', exercicios: [{ exercicioId: 'supino', repeticoes: 8.5 }] }] }],
    ['carga negativa', 'ficha', { fichas: [{ nome: 'A', exercicios: [{ exercicioId: 'supino', cargaKg: -1 }] }] }],
    ['carga que não é número', 'ficha', { fichas: [{ nome: 'A', exercicios: [{ exercicioId: 'supino', cargaKg: '40' }] }] }],
    ['descanso acima do limite', 'ficha', { fichas: [{ nome: 'A', exercicios: [{ exercicioId: 'supino', descansoSegundos: 86401 }] }] }],
    ['repetições em exercício por tempo', 'ficha', { fichas: [{ nome: 'A', exercicios: [{ exercicioId: 'prancha', repeticoes: 10 }] }] }],
    ['duração em exercício por repetição', 'ficha', { fichas: [{ nome: 'A', exercicios: [{ exercicioId: 'flexao', duracaoSegundos: 30 }] }] }],
    ['carga em exercício sem carga', 'ficha', { fichas: [{ nome: 'A', exercicios: [{ exercicioId: 'esteira', cargaKg: 10 }] }] }],
    ['resumo acima de 2000 caracteres', 'ficha', { resumo: 'a'.repeat(2001), fichas: [fichaA] }],
    ['conjunto sem plano', 'conjunto', { fichas: [fichaA] }],
    ['plano com seis dias', 'conjunto', { fichas: [fichaA], plano: semana([0, null, null, null, null, null, null]).slice(0, 6) }],
    ['dia repetido no plano', 'conjunto', { fichas: [fichaA], plano: [...semana([0, null, null, null, null, null, null]).slice(0, 6), { dia: 'seg', ficha: null }] }],
    ['dia apontando ficha que não existe', 'conjunto', { fichas: [fichaA], plano: semana([1, null, null, null, null, null, null]) }],
    ['dia com posição negativa', 'conjunto', { fichas: [fichaA], plano: semana([-1, null, null, null, null, null, null]) }],
    ['plano só com descanso', 'conjunto', { fichas: [fichaA], plano: semana([null, null, null, null, null, null, null]) }],
  ] as const)('recusa %s', (_, tipo, gerada) => invalida(tipo, gerada));

  it('aceita os valores nos limites da publicação', () => {
    const { fichas } = propostaValida('ficha', { fichas: [{ nome: 'a'.repeat(120), exercicios: [
      { exercicioId: 'supino', series: 9999, repeticoes: 1, cargaKg: 0, descansoSegundos: 0 },
      { exercicioId: 'esteira', duracaoSegundos: 86400 },
    ] }] }, catalogo);
    expect(fichas[0].exercicios.map(({ recomendacao }) => recomendacao)).toEqual([
      { series: 9999, repeticoes: 1, cargaKg: 0, descansoSegundos: 0 }, { duracaoSegundos: 86400 },
    ]);
  });
});

describe('perguntasValidas', () => {
  it('devolve as perguntas aparadas', () => {
    expect(perguntasValidas([' Quantos dias por semana? ', 'Quais equipamentos?'])).toEqual(['Quantos dias por semana?', 'Quais equipamentos?']);
  });

  it('a mesma pergunta com outra caixa ou espaçamento conta uma vez, mantendo a primeira forma e a ordem', () => {
    expect(perguntasValidas(['Quantos dias?', ' quantos  DIAS? ', 'Quais equipamentos?', 'Quantos dias?'])).toEqual(['Quantos dias?', 'Quais equipamentos?']);
  });

  it('aceita as perguntas que ainda cabem no pedido e recusa uma a mais', () => {
    expect(perguntasValidas(['A?', 'B?'], 2)).toEqual(['A?', 'B?']);
    expect(() => perguntasValidas(['A?', 'B?', 'C?'], 2)).toThrow(PropostaIaInvalidaError);
    expect(() => perguntasValidas(['A?'], 0)).toThrow(PropostaIaInvalidaError);
  });

  it('o que cabe é contado depois de tirar as repetidas', () => {
    expect(perguntasValidas(['A?', 'a?', 'B?'], 2)).toEqual(['A?', 'B?']);
  });

  it.each([
    ['nenhuma pergunta', []],
    ['mais de dez perguntas', Array.from({ length: 11 }, () => 'Qual?')],
    ['pergunta vazia', ['  ']],
    ['pergunta que não é texto', [42]],
    ['pergunta acima de 500 caracteres', ['a'.repeat(501)]],
    ['resposta sem lista', undefined],
  ])('recusa %s', (_, perguntas) => {
    expect(() => perguntasValidas(perguntas)).toThrow(PropostaIaInvalidaError);
  });
});
