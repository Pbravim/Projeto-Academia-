import { type PesoResumoDependencies, usePesoResumo } from '../../peso/hooks/usePesoResumo';
import { useTabActive } from '../../shared/tabActivity';

import { PesoResumoCard } from './PesoResumoCard';

interface PesoResumoConectadoProps {
  dependencies: PesoResumoDependencies;
  onPress?: () => void;
}

/** Carrega o resumo do peso quando a aba fica visível e mostra o cartão; nada aparece até carregar. */
export function PesoResumoConectado({ dependencies, onPress }: PesoResumoConectadoProps) {
  const resumo = usePesoResumo(dependencies, useTabActive());
  return resumo ? <PesoResumoCard resumo={resumo} onPress={onPress} /> : null;
}
