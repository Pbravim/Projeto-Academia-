/**
 * A flexão de braço existiu com dois IDs: o das migrations antigas e o do catálogo atual.
 * Vale o do catálogo. O outro continua a chegar de fora (servidor, aparelho com app antigo,
 * dados guardados) e é trocado na entrada. Ver docs/exercises/catalog-maintenance.md §14.
 */
export const FLEXAO_ID_ANTIGO = 'seed-ex-007';
export const FLEXAO_ID = 'seed-ex-045';

export const idAtualDoExercicio = (id: string): string => (id === FLEXAO_ID_ANTIGO ? FLEXAO_ID : id);
