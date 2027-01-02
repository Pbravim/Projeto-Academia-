import { useContext, useMemo } from 'react';

import { sessoesAnterioresDoExercicio } from '../../../domain/progressao/sessoesAnteriores';
import { sugerirPeloBloco, type SugestaoDoBloco } from '../../../domain/progressao/sugestaoDoBloco';
import { RegraDoBlocoContext } from '../../shared/regraDoBloco';
import { KG_VALUES } from '../cargaValues';
import { SessaoProgressaoContext } from '../components/SessaoProgressaoContext';

/** Sugestão pela regra do bloco e pela última sessão; `null` quando não há o que sugerir. */
export function useSugestaoDoBloco(
  sessaoExercicioId: string,
  repeticoes: number | null,
  repeticoesMax: number | null,
): SugestaoDoBloco | null {
  const regra = useContext(RegraDoBlocoContext);
  const historico = useContext(SessaoProgressaoContext)?.get(sessaoExercicioId);
  return useMemo(() => {
    if (!regra || !historico) return null;
    const [ultima] = sessoesAnterioresDoExercicio(historico, 1);
    return sugerirPeloBloco(regra, ultima?.series ?? null, { repeticoes, repeticoesMax }, KG_VALUES);
  }, [regra, historico, repeticoes, repeticoesMax]);
}
