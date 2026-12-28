import { useEffect, useMemo, useState } from 'react';

import type { ListRegistrosPesoUseCase } from '../../../application/peso/use-cases/ListRegistrosPesoUseCase';
import type { RegistroPesoPrimitives } from '../../../domain/peso/entities/RegistroPeso';
import type { AppLogger } from '../../../infrastructure/logging/AppLogger';
import { useLocale } from '../../shared/i18n';
import { buildPesoResumoViewModel, type PesoResumoViewModel } from '../presenters/buildPesoResumoViewModel';

export interface PesoResumoDependencies {
  listRegistrosPeso: ListRegistrosPesoUseCase;
  logger: AppLogger;
}

/**
 * Resumo do peso para outra aba. Recarrega cada vez que `ativo` volta a ser verdadeiro: o peso é
 * registrado no Perfil, e as abas ficam montadas (keep-alive).
 * Devolve `undefined` sem dependências, enquanto carrega e em falha — o cartão não aparece.
 */
export function usePesoResumo(
  dependencies: PesoResumoDependencies | undefined, ativo = true,
): PesoResumoViewModel | undefined {
  const locale = useLocale();
  const [registros, setRegistros] = useState<RegistroPesoPrimitives[] | undefined>(undefined);

  useEffect(() => {
    if (!dependencies || !ativo) return undefined;
    let cancelado = false;
    dependencies.listRegistrosPeso.execute().then(
      (lista) => { if (!cancelado) setRegistros(lista); },
      (error: unknown) => { dependencies.logger.error('peso.resumo_load_failed', error); },
    );
    return () => { cancelado = true; };
  }, [dependencies, ativo]);

  return useMemo(
    () => (registros ? buildPesoResumoViewModel(registros, new Date(), locale) : undefined),
    [registros, locale],
  );
}
