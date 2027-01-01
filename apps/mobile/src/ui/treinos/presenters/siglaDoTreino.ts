const prefixo = (nome: string) => nome.trim().substring(0, 3).toUpperCase();

/**
 * Sigla de três letras do treino para as células da semana. O normal é o
 * começo do nome ("Upper A" → "UPP"); quando outro treino da lista começa
 * igual ("Lower A" e "Lower B"), a última letra passa a ser a inicial da
 * última palavra ("LOA" e "LOB"), para os dois não ficarem idênticos.
 */
export function siglaDoTreino(nome: string, todosOsNomes: readonly string[] = []): string {
  const base = prefixo(nome);
  const atual = nome.trim();
  const repetida = todosOsNomes.some((outro) => outro.trim() !== atual && prefixo(outro) === base);
  if (!repetida) return base;
  const palavras = atual.split(/\s+/).filter(Boolean);
  if (palavras.length < 2) return base;
  return (palavras[0].substring(0, 2) + palavras[palavras.length - 1].charAt(0)).toUpperCase();
}
