import type { ExercicioDePrescricao, PropostaAlteracaoIa } from '@academia/contracts';

/**
 * Os exercícios da ficha depois de aprovada a proposta da IA, como a API os publica (`conteudoComProposta`),
 * no que diz respeito a séries, repetições e duração. Método, grupo e teto da faixa, que o servidor mantém,
 * não entram aqui.
 */
export function exerciciosAposProposta(
  atuais: ExercicioDePrescricao[], { tipo, exercicio, novoExercicio, recomendacao }: PropostaAlteracaoIa,
): ExercicioDePrescricao[] {
  if (tipo === 'remover') return atuais.filter(({ id }) => id !== exercicio?.id);
  if (tipo === 'ajustar') return atuais.map((item) => item.id === exercicio?.id ? { ...item, recomendacao } : item);
  const novo = { ...novoExercicio!, recomendacao };
  return tipo === 'substituir' ? atuais.map((item) => item.id === exercicio?.id ? novo : item) : [...atuais, novo];
}
