/** A mesma comparação da regra de nome repetido do `CreateTreinoUseCase`. */
const chave = (nome: string) => nome.trim().replace(/\s+/g, ' ').toLowerCase();

/** O próprio nome, se ainda não há treino com ele; senão "Nome (2)", "Nome (3)"... */
export function nomeLivre(nome: string, existentes: string[]): string {
  const usados = new Set(existentes.map(chave));
  if (!usados.has(chave(nome))) return nome;
  const base = nome.replace(/ \(\d+\)$/, '');
  let numero = 2;
  while (usados.has(chave(`${base} (${numero})`))) numero += 1;
  return `${base} (${numero})`;
}
