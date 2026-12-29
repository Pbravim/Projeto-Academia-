import { useEffect, useMemo, useState } from 'react';

import type { ExercicioEvolucao, GetTreinoEvolucaoUseCase } from '../../../application/dashboard/use-cases/GetTreinoEvolucaoUseCase';
import type { AppLogger } from '../../../infrastructure/logging/AppLogger';
import { useLocale } from '../../shared/i18n/localeContext';
import { buildExerciciosEvolucaoViewModel, type ExercicioEvolucaoItem } from '../presenters/buildExerciciosEvolucaoViewModel';

interface Deps {
  getTreinoEvolucao: GetTreinoEvolucaoUseCase;
  logger: AppLogger;
}

/**
 * Evolução de todos os exercícios, de qualquer treino. Recarrega cada vez que a
 * aba volta a ficar visível (`ativo`) e quando `versao` muda (após apagar ou
 * arquivar sessão). Falha de leitura só esconde a lista; o resto da aba segue.
 */
export function useExerciciosEvolucaoController(deps: Deps, ativo: boolean, versao: unknown): ExercicioEvolucaoItem[] {
  const locale = useLocale();
  const [exercicios, setExercicios] = useState<ExercicioEvolucao[]>([]);

  useEffect(() => {
    if (!ativo) return undefined;
    let cancelado = false;
    deps.getTreinoEvolucao.execute(null).then((resultado) => {
      if (!cancelado) setExercicios(resultado);
    }).catch((error) => {
      deps.logger.error('exercicios_evolucao.load_failed', error);
    });
    return () => { cancelado = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deps é injetado uma vez (DI)
  }, [ativo, versao]);

  return useMemo(() => buildExerciciosEvolucaoViewModel(exercicios, locale), [exercicios, locale]);
}
