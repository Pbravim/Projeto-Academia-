import type { ExecucaoExercicio } from '../../../domain/historico/repositories/HistoricoRepository';
import { serieDeTopo, variacaoDeTopo } from '../../../domain/progressao/serieDeTopo';
import { sessoesAnterioresDoExercicio } from '../../../domain/progressao/sessoesAnteriores';
import { textoDaSerie, textoDaVariacao, type VariacaoExibida } from '../../dashboard/presenters/buildExerciciosEvolucaoViewModel';
import type { AppLocale } from '../../shared/i18n/core';
import { formatShortDate } from '../../shared/i18n/formatters';

export interface UltimaAnteriorViewModel {
  ultima: { data: string; serie: string };
  anterior: { data: string; serie: string } | null;
  variacao: VariacaoExibida | null;
}

/**
 * O que a pessoa reconhece do treino — carga × repetições da série mais pesada —
 * na última sessão e na anterior, antes de qualquer número estimado.
 */
export function buildUltimaAnteriorViewModel(execucoes: ExecucaoExercicio[], locale: AppLocale): UltimaAnteriorViewModel | null {
  const [ultima, anterior] = sessoesAnterioresDoExercicio(execucoes, 2)
    .map((sessao) => ({ data: sessao.dataExecucao, topo: serieDeTopo(sessao.series) }));
  if (!ultima?.topo) return null;
  const lado = (s: { data: string; topo: NonNullable<typeof ultima.topo> }) => ({ data: formatShortDate(s.data, locale), serie: textoDaSerie(s.topo, locale) });
  return {
    ultima: lado({ data: ultima.data, topo: ultima.topo }),
    anterior: anterior?.topo ? lado({ data: anterior.data, topo: anterior.topo }) : null,
    variacao: anterior?.topo ? textoDaVariacao(variacaoDeTopo(ultima.topo, anterior.topo), locale) : null,
  };
}
