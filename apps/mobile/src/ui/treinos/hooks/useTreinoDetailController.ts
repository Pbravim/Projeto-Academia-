import { startTransition, useEffect, useRef, useState } from 'react';

import type { ListExercisesUseCase } from '../../../application/exercises/use-cases/ListExercisesUseCase';
import { ExercicioJaNoTreinoError } from '../../../application/treinos/errors/ExercicioJaNoTreinoError';
import type { AddExercicioAoTreinoUseCase } from '../../../application/treinos/use-cases/AddExercicioAoTreinoUseCase';
import type { DesfazerRemocaoDoTreinoUseCase } from '../../../application/treinos/use-cases/DesfazerRemocaoDoTreinoUseCase';
import type { ExportarTreinoUseCase } from '../../../application/treinos/use-cases/ExportarTreinoUseCase';
import type { ListTreinoExerciciosUseCase } from '../../../application/treinos/use-cases/ListTreinoExerciciosUseCase';
import type { RemoveExercicioDoTreinoUseCase } from '../../../application/treinos/use-cases/RemoveExercicioDoTreinoUseCase';
import type { ReordenarExerciciosUseCase } from '../../../application/treinos/use-cases/ReordenarExerciciosUseCase';
import type { UpdateTreinoUseCase } from '../../../application/treinos/use-cases/UpdateTreinoUseCase';
import type { ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';
import type { TreinoPrimitives } from '../../../domain/treinos/entities/Treino';
import type { MetodoExercicio , TreinoExercicioPrimitives } from '../../../domain/treinos/entities/TreinoExercicio';
import type { AppLogger } from '../../../infrastructure/logging/AppLogger';
import { translate, useLocale } from '../../shared/i18n';

import { type RemocaoPendente, useRemocaoPendente } from './useRemocaoPendente';

export interface TreinoDetailControllerDependencies {
  listTreinoExercicios: ListTreinoExerciciosUseCase;
  addExercicioAoTreino: AddExercicioAoTreinoUseCase;
  removeExercicioDoTreino: RemoveExercicioDoTreinoUseCase;
  /** Ausente = remover um exercício não oferece "Desfazer". */
  desfazerRemocao?: DesfazerRemocaoDoTreinoUseCase;
  reordenarExercicios: ReordenarExerciciosUseCase;
  updateTreino: UpdateTreinoUseCase;
  listExercises: ListExercisesUseCase;
  updateRecomendacoes: (id: string, series: number | null, execucoes: number | null, cargaPadrao: number | null, tempoDescansoSegundos: number | null) => Promise<void>;
  /** Faixa de repetições (teto) e esforço alvo; ausente = a tela não oferece os campos. */
  updateFaixa?: (id: string, execucoesMaximas: number | null, rirAlvo: number | null) => Promise<void>;
  updateMetodoGrupo: (id: string, metodo: MetodoExercicio, grupoId: string | null) => Promise<void>;
  listAlternativas: (exercicioId: string) => Promise<ExercisePrimitives[]>;
  addAlternativa: (exercicioId: string, alternativaId: string) => Promise<void>;
  removeAlternativa: (exercicioId: string, alternativaId: string) => Promise<void>;
  getSessaoAtiva: () => Promise<{ id: string; treinoNomeSnapshot: string } | null>;
  cancelarSessao: (sessaoId: string) => Promise<void>;
  exportarTreino: ExportarTreinoUseCase;
  compartilharArquivo: (nomeArquivo: string, conteudo: string, dialogTitle: string) => Promise<void>;
  logger: AppLogger;
}

export interface TreinoDetailControllerState {
  treino: TreinoPrimitives;
  treinoExercicios: TreinoExercicioPrimitives[];
  availableExercises: ExercisePrimitives[];
  exercisesById: Map<string, ExercisePrimitives>;
  errorMessage: string | null;
  feedbackMessage: string | null;
  /** True até a ficha do treino chegar (#115); a tela mostra o indicador e não o estado vazio. */
  isLoading?: boolean;
  /** True enquanto um reorder está pendente — a tela desabilita as setas ↑/↓. */
  isReordering: boolean;
  onAddExercicio: (exercicioId: string) => Promise<void>;
  onAddMultiplosExercicios: (exercicioIds: string[]) => Promise<void>;
  onRemoveExercicio: (treinoExercicioId: string) => Promise<void>;
  /** O exercício recém-removido, enquanto ainda dá para devolvê-lo ao treino. */
  remocaoPendente?: RemocaoPendente | null;
  onDesfazerRemocao?: () => Promise<void>;
  onMoveUp: (treinoExercicioId: string) => Promise<void>;
  onMoveDown: (treinoExercicioId: string) => Promise<void>;
  onMoveUpInGroup: (treinoExercicioId: string) => Promise<void>;
  onMoveDownInGroup: (treinoExercicioId: string) => Promise<void>;
  /** `false` = não salvou (o erro já está em `errorMessage`). */
  onUpdateRecomendacoes: (treinoExercicioId: string, series: number | null, execucoes: number | null, cargaPadrao: number | null, tempoDescansoSegundos: number | null) => Promise<boolean | void>;
  onUpdateFaixa?: (treinoExercicioId: string, execucoesMaximas: number | null, rirAlvo: number | null) => Promise<boolean>;
  onUpdateMetodoGrupo: (treinoExercicioId: string, metodo: MetodoExercicio, grupoId: string | null) => Promise<void>;
  onUpdateNome: (novoNome: string) => Promise<void>;
  onUpdateObjetivo: (novoObjetivo: string | null) => Promise<void>;
  alternativasByExercicioId: Map<string, ExercisePrimitives[]>;
  onAddAlternativa: (exercicioId: string, alternativaId: string) => Promise<void>;
  onRemoveAlternativa: (exercicioId: string, alternativaId: string) => Promise<void>;
  getSessaoAtiva: () => Promise<{ id: string; treinoNomeSnapshot: string } | null>;
  cancelarSessao: (sessaoId: string) => Promise<void>;
  isExporting: boolean;
  onExportar: () => Promise<void>;
  onBack: () => void;
  onGoToSessao: () => void;
}

export function useTreinoDetailController(
  treino: TreinoPrimitives,
  dependencies: TreinoDetailControllerDependencies,
  onBack: () => void,
  onGoToSessao: () => void
): TreinoDetailControllerState {
  const locale = useLocale();
  const [localTreino, setLocalTreino] = useState<TreinoPrimitives>(treino);
  const [treinoExercicios, setTreinoExercicios] = useState<TreinoExercicioPrimitives[]>([]);
  const [availableExercises, setAvailableExercises] = useState<ExercisePrimitives[]>([]);
  const [exercisesById, setExercisesById] = useState<Map<string, ExercisePrimitives>>(new Map());
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [isReordering, setIsReordering] = useState(false);
  const [alternativasByExercicioId, setAlternativasByExercicioId] = useState<Map<string, ExercisePrimitives[]>>(new Map());
  const [isExporting, setIsExporting] = useState(false);

  const [isLoading, setIsLoading] = useState(true);

  // #115: a ficha e o catálogo aparecem assim que chegam; as alternativas (1 consulta
  // por exercício) completam depois, sem segurar a lista nem o fim do carregamento.
  const loadData = async () => {
    let exercicios: TreinoExercicioPrimitives[];
    try {
      const [ficha, exercises] = await Promise.all([
        dependencies.listTreinoExercicios.execute(treino.id),
        dependencies.listExercises.execute(),
      ]);
      exercicios = ficha;
      startTransition(() => {
        setTreinoExercicios(ficha);
        setAvailableExercises(exercises);
        setExercisesById(new Map(exercises.map((e) => [e.id, e])));
      });
    } catch (error) {
      dependencies.logger.error('treino_detail.load_failed', error);
      setErrorMessage(translate(locale, 'treinos.detail.errors.load'));
      return;
    } finally {
      setIsLoading(false);
    }

    try {
      const alternativasEntries = await Promise.all(
        exercicios.map(async (te) => {
          const alts = await dependencies.listAlternativas(te.exercicioId);
          return [te.exercicioId, alts] as const;
        })
      );
      startTransition(() => {
        setAlternativasByExercicioId(new Map(alternativasEntries));
      });
    } catch (error) {
      dependencies.logger.error('treino_detail.load_failed', error);
      setErrorMessage(translate(locale, 'treinos.detail.errors.load'));
    }
  };

  useEffect(() => {
    setIsLoading(true);
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadData é recriada a cada render; este efeito deve recarregar só quando o treino muda
  }, [treino.id]);

  // Guard por exercício: double-tap não duplica (o domínio rejeita), mas exibia
  // um "já está no treino" espúrio para um toque repetido do mesmo dedo.
  const addingExercicioIds = useRef(new Set<string>());
  const onAddExercicio = async (exercicioId: string) => {
    if (addingExercicioIds.current.has(exercicioId)) return;
    addingExercicioIds.current.add(exercicioId);
    setErrorMessage(null);
    setFeedbackMessage(null);

    try {
      const newTe = await dependencies.addExercicioAoTreino.execute({ treinoId: treino.id, exercicioId });
      // Optimistic update to avoid scroll jump
      setTreinoExercicios((prev) => [...prev, newTe]);
      setAvailableExercises((prev) => prev.filter((e) => e.id !== exercicioId));
    } catch (error) {
      dependencies.logger.error('treino_detail.add_exercicio_failed', error, { exercicioId });

      if (error instanceof ExercicioJaNoTreinoError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage(translate(locale, 'treinos.detail.errors.addExercicio'));
      }
    } finally {
      addingExercicioIds.current.delete(exercicioId);
    }
  };

  const onAddMultiplosExercicios = async (exercicioIds: string[]) => {
    setErrorMessage(null);
    setFeedbackMessage(null);

    const novos: TreinoExercicioPrimitives[] = [];
    const addedIds = new Set<string>();

    for (const exercicioId of exercicioIds) {
      try {
        const newTe = await dependencies.addExercicioAoTreino.execute({ treinoId: treino.id, exercicioId });
        novos.push(newTe);
        addedIds.add(exercicioId);
      } catch (error) {
        dependencies.logger.error('treino_detail.add_exercicio_failed', error, { exercicioId });
        if (error instanceof ExercicioJaNoTreinoError) {
          setErrorMessage(error.message);
        } else {
          setErrorMessage(translate(locale, 'treinos.detail.errors.addMultiplos'));
        }
      }
    }

    if (novos.length > 0) {
      setTreinoExercicios((prev) => [...prev, ...novos]);
      setAvailableExercises((prev) => prev.filter((e) => !addedIds.has(e.id)));
    }
  };

  const { pendente: remocaoPendente, registrar: registrarRemocao, desfazer: onDesfazerRemocao } = useRemocaoPendente(async ({ id, antes }) => {
    await dependencies.desfazerRemocao?.execute({ removidoId: id, antes });
    await loadData();
  }, (error) => dependencies.logger.error('treino_detail.desfazer_remocao_failed', error));

  const onRemoveExercicio = async (treinoExercicioId: string) => {
    setErrorMessage(null);
    setFeedbackMessage(null);

    try {
      // O que está salvo, e não o da tela: ela pode não ter se refeito desde a última remoção ou gravação.
      const antes = await dependencies.listTreinoExercicios.execute(treino.id);
      // If removing from a 2-member group, dissolve the group so the last member isn't orphaned
      const te = antes.find((x) => x.id === treinoExercicioId);
      // Já saiu do treino e a tela ainda não se refez: não há o que remover, nem erro a mostrar.
      if (!te) { await loadData(); return; }
      if (te.grupoId) {
        const grupoMembers = antes.filter((x) => x.grupoId === te.grupoId);
        if (grupoMembers.length === 2) {
          const restante = grupoMembers.find((x) => x.id !== treinoExercicioId);
          if (restante) {
            await dependencies.updateMetodoGrupo(restante.id, restante.metodo, null);
          }
        }
      }

      await dependencies.removeExercicioDoTreino.execute(treinoExercicioId);
      if (dependencies.desfazerRemocao) {
        registrarRemocao({ id: te.id, nome: exercisesById.get(te.exercicioId)?.name ?? '', antes });
      }
      await loadData();
    } catch (error) {
      dependencies.logger.error('treino_detail.remove_exercicio_failed', error, { treinoExercicioId });
      setErrorMessage(translate(locale, 'treinos.detail.errors.remove'));
    }
  };

  // Guard de in-flight: dois taps rápidos nas setas disparavam reorders
  // concorrentes calculados sobre a lista stale — a segunda gravação usava a
  // ordem antiga e o resultado final ficava imprevisível. Ref (não state):
  // o segundo tap chega antes do re-render.
  const reorderInFlight = useRef(false);
  const reorder = async (newIds: string[]) => {
    if (reorderInFlight.current) return;
    reorderInFlight.current = true;
    setIsReordering(true);
    // #118: a nova ordem aparece já no toque; gravar não recarrega catálogo nem
    // alternativas. Se a gravação falhar, a lista volta à ordem salva.
    const posicao = new Map(newIds.map((id, i) => [id, i + 1]));
    setTreinoExercicios((prev) => prev.map((te) => ({ ...te, ordem: posicao.get(te.id) ?? te.ordem })));
    try {
      await dependencies.reordenarExercicios.execute({
        treinoId: treino.id,
        treinoExercicioIds: newIds,
      });
    } catch (error) {
      dependencies.logger.error('treino_detail.reorder_failed', error);
      setErrorMessage(translate(locale, 'treinos.detail.errors.reorder'));
      await loadData();
    } finally {
      reorderInFlight.current = false;
      setIsReordering(false);
    }
  };

  // Builds ordered blocks: grouped exercises with the same grupoId form a single block.
  function buildBlocks(sorted: TreinoExercicioPrimitives[]): TreinoExercicioPrimitives[][] {
    const blocks: TreinoExercicioPrimitives[][] = [];
    for (const te of sorted) {
      if (te.grupoId) {
        const last = blocks[blocks.length - 1];
        if (last && last[0].grupoId === te.grupoId) {
          last.push(te);
          continue;
        }
      }
      blocks.push([te]);
    }
    return blocks;
  }

  const onMoveUp = async (treinoExercicioId: string) => {
    const sorted = [...treinoExercicios].sort((a, b) => a.ordem - b.ordem);
    const blocks = buildBlocks(sorted);
    const blockIdx = blocks.findIndex((b) => b.some((te) => te.id === treinoExercicioId));
    if (blockIdx <= 0) return;
    const moved = [...blocks];
    [moved[blockIdx - 1], moved[blockIdx]] = [moved[blockIdx], moved[blockIdx - 1]];
    await reorder(moved.flat().map((te) => te.id));
  };

  const onMoveDown = async (treinoExercicioId: string) => {
    const sorted = [...treinoExercicios].sort((a, b) => a.ordem - b.ordem);
    const blocks = buildBlocks(sorted);
    const blockIdx = blocks.findIndex((b) => b.some((te) => te.id === treinoExercicioId));
    if (blockIdx < 0 || blockIdx >= blocks.length - 1) return;
    const moved = [...blocks];
    [moved[blockIdx], moved[blockIdx + 1]] = [moved[blockIdx + 1], moved[blockIdx]];
    await reorder(moved.flat().map((te) => te.id));
  };

  const onMoveUpInGroup = async (treinoExercicioId: string) => {
    const sorted = [...treinoExercicios].sort((a, b) => a.ordem - b.ordem);
    const te = sorted.find((x) => x.id === treinoExercicioId);
    if (!te?.grupoId) return;
    const members = sorted.filter((x) => x.grupoId === te.grupoId);
    const idxInGroup = members.findIndex((x) => x.id === treinoExercicioId);
    if (idxInGroup <= 0) return;
    const prev = members[idxInGroup - 1];
    const newIds = sorted.map((x) => x.id);
    const iA = sorted.findIndex((x) => x.id === prev.id);
    const iB = sorted.findIndex((x) => x.id === treinoExercicioId);
    [newIds[iA], newIds[iB]] = [newIds[iB], newIds[iA]];
    await reorder(newIds);
  };

  const onMoveDownInGroup = async (treinoExercicioId: string) => {
    const sorted = [...treinoExercicios].sort((a, b) => a.ordem - b.ordem);
    const te = sorted.find((x) => x.id === treinoExercicioId);
    if (!te?.grupoId) return;
    const members = sorted.filter((x) => x.grupoId === te.grupoId);
    const idxInGroup = members.findIndex((x) => x.id === treinoExercicioId);
    if (idxInGroup >= members.length - 1) return;
    const next = members[idxInGroup + 1];
    const newIds = sorted.map((x) => x.id);
    const iA = sorted.findIndex((x) => x.id === treinoExercicioId);
    const iB = sorted.findIndex((x) => x.id === next.id);
    [newIds[iA], newIds[iB]] = [newIds[iB], newIds[iA]];
    await reorder(newIds);
  };

  const updateFaixa = dependencies.updateFaixa;
  const onUpdateFaixa = updateFaixa ? async (treinoExercicioId: string, execucoesMaximas: number | null, rirAlvo: number | null) => {
    try {
      await updateFaixa(treinoExercicioId, execucoesMaximas, rirAlvo);
      setTreinoExercicios((prev) => prev.map((te) => (te.id === treinoExercicioId ? { ...te, execucoesMaximas, rirAlvo } : te)));
      return true;
    } catch (error) {
      dependencies.logger.error('treino_detail.update_faixa_failed', error);
      setErrorMessage(translate(locale, 'treinos.detail.errors.updateRecomendacoes'));
      return false;
    }
  } : undefined;

  const onUpdateRecomendacoes = async (treinoExercicioId: string, series: number | null, execucoes: number | null, cargaPadrao: number | null, tempoDescansoSegundos: number | null) => {
    try {
      await dependencies.updateRecomendacoes(treinoExercicioId, series, execucoes, cargaPadrao, tempoDescansoSegundos);
      setTreinoExercicios((prev) =>
        prev.map((te) =>
          te.id === treinoExercicioId
            ? { ...te, seriesRecomendadas: series, execucoesRecomendadas: execucoes, cargaPadrao, tempoDescansoSegundos }
            : te
        )
      );
      return true;
    } catch (error) {
      dependencies.logger.error('treino_detail.update_recomendacoes_failed', error);
      setErrorMessage(translate(locale, 'treinos.detail.errors.updateRecomendacoes'));
      return false;
    }
  };

  const onUpdateMetodoGrupo = async (treinoExercicioId: string, metodo: MetodoExercicio, grupoId: string | null) => {
    try {
      await dependencies.updateMetodoGrupo(treinoExercicioId, metodo, grupoId);
      setTreinoExercicios((prev) =>
        prev.map((te) => te.id === treinoExercicioId ? { ...te, metodo, grupoId } : te)
      );
    } catch (error) {
      dependencies.logger.error('treino_detail.update_metodo_grupo_failed', error);
      setErrorMessage(translate(locale, 'treinos.detail.errors.updateMetodo'));
    }
  };

  const onUpdateNome = async (novoNome: string) => {
    setErrorMessage(null);
    try {
      const updated = await dependencies.updateTreino.execute({
        id: treino.id,
        name: novoNome,
        objetivo: localTreino.objetivo,
      });
      setLocalTreino(updated);
    } catch (error) {
      dependencies.logger.error('treino_detail.update_nome_failed', error);
      setErrorMessage(translate(locale, 'treinos.detail.errors.rename'));
    }
  };

  const onAddAlternativa = async (exercicioId: string, alternativaId: string) => {
    try {
      await dependencies.addAlternativa(exercicioId, alternativaId);
      const updated = await dependencies.listAlternativas(exercicioId);
      setAlternativasByExercicioId((prev) => new Map(prev).set(exercicioId, updated));
    } catch (error) {
      dependencies.logger.error('treino_detail.add_alternativa_failed', error);
    }
  };

  const onRemoveAlternativa = async (exercicioId: string, alternativaId: string) => {
    try {
      await dependencies.removeAlternativa(exercicioId, alternativaId);
      setAlternativasByExercicioId((prev) => {
        const next = new Map(prev);
        next.set(exercicioId, (next.get(exercicioId) ?? []).filter((a) => a.id !== alternativaId));
        return next;
      });
    } catch (error) {
      dependencies.logger.error('treino_detail.remove_alternativa_failed', error);
    }
  };

  const onExportar = async () => {
    setErrorMessage(null);
    setIsExporting(true);
    try {
      const { nomeArquivo, conteudo } = await dependencies.exportarTreino.execute(treino.id);
      await dependencies.compartilharArquivo(nomeArquivo, conteudo, translate(locale, 'treinos.exportar.botao'));
    } catch (error) {
      dependencies.logger.error('treino_detail.export_failed', error);
      setErrorMessage(translate(locale, 'treinos.exportar.erro'));
    } finally {
      setIsExporting(false);
    }
  };

  const onUpdateObjetivo = async (novoObjetivo: string | null) => {
    setErrorMessage(null);
    try {
      const updated = await dependencies.updateTreino.execute({
        id: treino.id,
        name: localTreino.name,
        objetivo: novoObjetivo,
      });
      setLocalTreino(updated);
    } catch (error) {
      dependencies.logger.error('treino_detail.update_objetivo_failed', error);
      setErrorMessage(translate(locale, 'treinos.detail.errors.updateObjetivo'));
    }
  };

  return {
    treino: localTreino,
    treinoExercicios,
    isLoading,
    availableExercises,
    exercisesById,
    errorMessage,
    feedbackMessage,
    isReordering,
    onAddExercicio,
    onAddMultiplosExercicios,
    onRemoveExercicio,
    remocaoPendente,
    onDesfazerRemocao,
    onMoveUp,
    onMoveDown,
    onMoveUpInGroup,
    onMoveDownInGroup,
    onUpdateRecomendacoes,
    onUpdateFaixa,
    onUpdateMetodoGrupo,
    onUpdateNome,
    onUpdateObjetivo,
    alternativasByExercicioId,
    onAddAlternativa,
    onRemoveAlternativa,
    getSessaoAtiva: dependencies.getSessaoAtiva,
    cancelarSessao: dependencies.cancelarSessao,
    isExporting,
    onExportar,
    onBack,
    onGoToSessao,
  };
}
