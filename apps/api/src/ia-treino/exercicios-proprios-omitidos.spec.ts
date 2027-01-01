import { CodigosDeExercicio, MAXIMO_EXERCICIOS_PROPRIOS_IA, mensagensDaAvaliacao, mensagensDaGeracao } from './pedido-chat-ia';
import type { ExercicioDoCatalogoIa, PedidoGeracaoTreinoIa } from './provedor-ia-treino';

const global: ExercicioDoCatalogoIa = { id: 'supino', nome: 'Supino', tipo: 'reps_load', grupoMuscular: 'peito' };
const proprios = (quantos: number): ExercicioDoCatalogoIa[] =>
  Array.from({ length: quantos }, (_, i) => ({ ...global, id: `p${i}`, nome: `Próprio ${i}`, proprio: true }));
const pedido = (catalogo: ExercicioDoCatalogoIa[]): PedidoGeracaoTreinoIa => ({
  tipo: 'ficha', preferencias: { respostas: [] }, catalogo, maximoPerguntas: 20,
  contexto: { fichas: [], historico: [], avaliacoes: [] },
});

describe.each([
  ['geração', (entrada: PedidoGeracaoTreinoIa) => mensagensDaGeracao(entrada, new CodigosDeExercicio())],
  ['avaliação', (entrada: PedidoGeracaoTreinoIa) => mensagensDaAvaliacao({ ...entrada, preferencias: { respostas: [] } }, new CodigosDeExercicio())],
])('na %s: exercícios próprios cortados (#296)', (_operacao, mensagens) => {
  it('o pedido diz quantos ficaram de fora, contando só os próprios', () => {
    const { instrucoes, dados } = mensagens(pedido([...proprios(MAXIMO_EXERCICIOS_PROPRIOS_IA + 7), global]));

    expect(JSON.parse(dados)).toMatchObject({ exerciciosPropriosOmitidos: 7 });
    expect(instrucoes).toContain('"exerciciosPropriosOmitidos"');
  });

  it('sem corte, o campo não existe', () => {
    const { dados } = mensagens(pedido([...proprios(MAXIMO_EXERCICIOS_PROPRIOS_IA), global]));

    expect(JSON.parse(dados)).not.toHaveProperty('exerciciosPropriosOmitidos');
  });
});
