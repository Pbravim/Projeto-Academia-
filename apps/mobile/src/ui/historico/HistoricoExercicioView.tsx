import { type HistoricoExercicioControllerDependencies, useHistoricoExercicioController } from './hooks/useHistoricoExercicioController';
import { HistoricoExercicioScreen } from './screens/HistoricoExercicioScreen';

interface Props {
  exercicioId: string;
  nome: string;
  dependencies: HistoricoExercicioControllerDependencies;
  onBack: () => void;
}

/** A tela de um exercício (última × anterior, gráficos, sessões) pronta para qualquer aba abrir. */
export function HistoricoExercicioView({ exercicioId, nome, dependencies, onBack }: Props) {
  const controller = useHistoricoExercicioController(exercicioId, nome, dependencies, onBack);
  return <HistoricoExercicioScreen {...controller} />;
}
