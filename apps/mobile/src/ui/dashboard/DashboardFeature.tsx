import { type ReactNode, useEffect, useState } from 'react';
import { BackHandler } from 'react-native';

import type { PesoResumoDependencies } from '../peso/hooks/usePesoResumo';
import { ExportFormatDialog } from '../shared/components/ExportFormatDialog';
import { useTabActive } from '../shared/tabActivity';

import type { DashboardControllerDependencies } from './hooks/useDashboardController';
import { useDashboardController } from './hooks/useDashboardController';
import { useExerciciosEvolucaoController } from './hooks/useExerciciosEvolucaoController';
import type { TreinoEvolucaoControllerDeps } from './hooks/useTreinoEvolucaoController';
import { useTreinoEvolucaoController } from './hooks/useTreinoEvolucaoController';
import { DashboardScreen } from './screens/DashboardScreen';
import { GerenciarSessoesScreen } from './screens/GerenciarSessoesScreen';
import { RecordesPessoaisScreen } from './screens/RecordesPessoaisScreen';
import { TreinoEvolucaoScreen } from './screens/TreinoEvolucaoScreen';

interface Props {
  dependencies: DashboardControllerDependencies & TreinoEvolucaoControllerDeps;
  /**
   * Tela de um exercício só, fornecida por quem monta o app. Sem isto a lista
   * de exercícios não aparece na aba.
   */
  renderExercicio?: (exercicioId: string, nome: string, onBack: () => void) => ReactNode;
  onGoToSessao?: () => void;
  /** Peso corporal para o cartão-resumo; sem isto o cartão não aparece. */
  peso?: PesoResumoDependencies;
  onAbrirPeso?: () => void;
}

interface TreinoSelected {
  treinoId: string;
  treinoNome: string;
}

type ActiveView =
  | { type: 'dashboard' }
  | { type: 'recordes' }
  | { type: 'evolucao'; treinoId: string; treinoNome: string }
  | { type: 'exercicio'; exercicioId: string; nome: string }
  | { type: 'sessoes'; treinoId: string | null; treinoNome: string };

export function DashboardFeature({ dependencies, onGoToSessao, peso, onAbrirPeso, renderExercicio }: Props) {
  const [view, setView] = useState<ActiveView>({ type: 'dashboard' });
  const tabActive = useTabActive();
  const controller = useDashboardController(dependencies);
  // `stats` muda quando uma sessão é apagada ou arquivada: a lista por exercício acompanha.
  const exerciciosEvolucao = useExerciciosEvolucaoController(dependencies, tabActive && Boolean(renderExercicio), controller.stats);

  useEffect(() => {
    // Keep-alive: aba oculta não registra handler (BackHandler é LIFO e ela
    // consumiria o back da aba visível).
    if (!tabActive) return undefined;
    if (view.type === 'dashboard') return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setView({ type: 'dashboard' });
      return true;
    });
    return () => sub.remove();
  }, [view.type, tabActive]);

  if (view.type === 'recordes') {
    return (
      <RecordesPessoaisScreen
        recordes={controller.stats?.recordesPessoais ?? []}
        onBack={() => setView({ type: 'dashboard' })}
      />
    );
  }

  if (view.type === 'exercicio' && renderExercicio) {
    return <>{renderExercicio(view.exercicioId, view.nome, () => setView({ type: 'dashboard' }))}</>;
  }

  if (view.type === 'evolucao') {
    return (
      <TreinoEvolucaoView
        treinoId={view.treinoId}
        treinoNome={view.treinoNome}
        dependencies={dependencies}
        onBack={() => setView({ type: 'dashboard' })}
      />
    );
  }

  if (view.type === 'sessoes') {
    // O cartão é por nome: o id é só o do treino mais recente com ele, e muda quando as sessões desse treino saem.
    const grupo = controller.stats?.evolucaoPorTreino.find((g) =>
      (view.treinoId === null ? g.treinoId === null : g.treinoId !== null && g.treinoNome === view.treinoNome));
    return (
      <GerenciarSessoesScreen
        treinoNome={view.treinoNome}
        livres={view.treinoId === null}
        sessoes={[...(grupo?.sessoes ?? []), ...(grupo?.sessoesAnteriores ?? [])]}
        sessoesArquivadas={grupo?.sessoesArquivadas ?? []}
        onArquivar={(id) => { void controller.onArquivarSessao(id); }}
        onDesarquivar={(id) => { void controller.onDesarquivarSessao(id); }}
        onDeletar={(id) => { void controller.onDeletarSessao(id); }}
        onArquivarTodas={(ids) => { void controller.onArquivarTodasSessoesTreino(ids); }}
        onDeletarTodas={(ids) => { void controller.onDeletarTodasSessoesTreino(ids); }}
        onBack={() => setView({ type: 'dashboard' })}
      />
    );
  }

  return (
    <>
      <DashboardScreen
        {...controller}
        onVerEvolucao={(treinoId, treinoNome) => setView({ type: 'evolucao', treinoId, treinoNome })}
        onVerRecordes={() => setView({ type: 'recordes' })}
        onGerenciarSessoes={(treinoId, treinoNome) => setView({ type: 'sessoes', treinoId, treinoNome })}
        onGoToSessao={onGoToSessao}
        peso={peso}
        onAbrirPeso={onAbrirPeso}
        exerciciosEvolucao={renderExercicio ? exerciciosEvolucao : undefined}
        onAbrirExercicio={(exercicioId, nome) => setView({ type: 'exercicio', exercicioId, nome })}
      />
      <ExportFormatDialog
        visible={controller.exportFormatoVisible}
        onSelect={(formato) => { void controller.onExportarFormato(formato); }}
        onClose={controller.onFecharExportar}
      />
    </>
  );
}

function TreinoEvolucaoView({
  treinoId,
  treinoNome,
  dependencies,
  onBack,
}: {
  treinoId: string;
  treinoNome: string;
  dependencies: TreinoEvolucaoControllerDeps;
  onBack: () => void;
}) {
  const { exercicios, isLoading, errorMessage } = useTreinoEvolucaoController(treinoId, dependencies);
  return (
    <TreinoEvolucaoScreen
      treinoNome={treinoNome}
      exercicios={exercicios}
      isLoading={isLoading}
      errorMessage={errorMessage}
      onBack={onBack}
    />
  );
}
