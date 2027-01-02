import type { SugestaoDoBloco } from '../../domain/progressao/sugestaoDoBloco';

import type { SugestaoProgressao } from './use-cases/SugerirProgressaoUseCase';

export type SugestaoDeCarga =
  | { origem: 'bloco'; sugestao: SugestaoDoBloco }
  | { origem: 'progressao'; sugestao: SugestaoProgressao };

/** A única sugestão de carga a mostrar (#315): a do bloco, se houver; senão, a de +2,5 kg. */
export function escolherSugestaoDeCarga(
  bloco: SugestaoDoBloco | null,
  progressao: SugestaoProgressao | null,
): SugestaoDeCarga | null {
  if (bloco) return { origem: 'bloco', sugestao: bloco };
  return progressao ? { origem: 'progressao', sugestao: progressao } : null;
}
