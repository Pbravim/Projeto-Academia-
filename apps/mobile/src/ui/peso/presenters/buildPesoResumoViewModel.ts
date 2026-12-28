import type { RegistroPesoPrimitives } from '../../../domain/peso/entities/RegistroPeso';
import { PERIODO_PESO_PADRAO } from '../../../domain/peso/estatisticasPeso';
import type { AppLocale } from '../../shared/i18n/core';

import { buildPesoEvolucaoViewModel, type VariacaoPesoViewModel } from './buildPesoEvolucaoViewModel';
import { buildPesoViewModel } from './buildPesoViewModel';

/** Resumo do peso para o cartão da aba Evolução. `pesoAtual` nulo = ainda sem registro. */
export interface PesoResumoViewModel {
  pesoAtual: string | null;
  mediaMovel: string | null;
  variacao: VariacaoPesoViewModel | null;
}

/** `registros` do mais novo para o mais antigo, como o repositório devolve. */
export function buildPesoResumoViewModel(
  registros: readonly RegistroPesoPrimitives[], hoje: Date, locale: AppLocale = 'pt-BR',
): PesoResumoViewModel {
  const evolucao = buildPesoEvolucaoViewModel(registros, PERIODO_PESO_PADRAO, hoje, locale);
  return {
    pesoAtual: buildPesoViewModel([...registros], locale).pesoAtual,
    mediaMovel: evolucao.mediaMovelAtual,
    variacao: evolucao.variacao,
  };
}
