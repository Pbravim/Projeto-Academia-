import type { RegraProgressao } from '../../domain/plano/entities/Plano';
import type { SugestaoDoBloco } from '../../domain/progressao/sugestaoDoBloco';

import type { SugestaoProgressao } from './use-cases/SugerirProgressaoUseCase';

export type SugestaoDeCarga =
  | { origem: 'bloco'; sugestao: SugestaoDoBloco }
  | { origem: 'progressao'; sugestao: SugestaoProgressao };

export interface SituacaoDoBloco {
  regra: RegraProgressao | null;
  /** `null`: o histórico ainda não foi lido (carregando ou a leitura falhou). */
  temSessaoAnterior: boolean | null;
}

/** Com regra no bloco, o +2,5 kg só vale sem nenhuma sessão anterior, e nunca em deload. */
function regraDoBlocoDecide({ regra, temSessaoAnterior }: SituacaoDoBloco): boolean {
  if (!regra || regra === 'livre') return false;
  return regra === 'deload' || temSessaoAnterior !== false;
}

/** A única sugestão de carga a mostrar (#315): a do bloco, se houver; senão, a de +2,5 kg. */
export function escolherSugestaoDeCarga(
  bloco: SugestaoDoBloco | null,
  progressao: SugestaoProgressao | null,
  situacao?: SituacaoDoBloco,
): SugestaoDeCarga | null {
  if (bloco) return { origem: 'bloco', sugestao: bloco };
  if (situacao && regraDoBlocoDecide(situacao)) return null;
  return progressao ? { origem: 'progressao', sugestao: progressao } : null;
}
