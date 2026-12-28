const DIACRITICOS = /[\u0300-\u036f]/g;

function chaveDeOrdenacao(texto: string): string {
  return texto.normalize('NFD').replace(DIACRITICOS, '').toLowerCase();
}

/**
 * Ordena por texto ignorando acento e caixa, sem `localeCompare`.
 *
 * No Hermes (Android) cada `localeCompare` atravessa para o colador nativo; ordenar o
 * catálogo (500+ exercícios, milhares de comparações) travava a tela. Aqui a chave de
 * cada item é calculada uma única vez e as comparações são de string simples.
 */
export function ordenarPorTexto<T>(itens: readonly T[], texto: (item: T) => string): T[] {
  return itens
    .map((item, indice) => {
      const original = texto(item);
      return { item, indice, original, chave: chaveDeOrdenacao(original) };
    })
    .sort((a, b) => {
      if (a.chave !== b.chave) return a.chave < b.chave ? -1 : 1;
      if (a.original !== b.original) return a.original < b.original ? -1 : 1;
      return a.indice - b.indice;
    })
    .map((entrada) => entrada.item);
}
