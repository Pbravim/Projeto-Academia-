import { startTransition, useCallback, useEffect, useRef, useState } from 'react';

import { DuplicateExerciseError } from '../../../application/exercises/errors/DuplicateExerciseError';
import { ExerciseNotFoundError } from '../../../application/exercises/errors/ExerciseNotFoundError';
import type { CreateExerciseUseCase } from '../../../application/exercises/use-cases/CreateExerciseUseCase';
import type { DeleteExerciseUseCase } from '../../../application/exercises/use-cases/DeleteExerciseUseCase';
import type { ListExercisesUseCase } from '../../../application/exercises/use-cases/ListExercisesUseCase';
import type { UpdateExerciseUseCase } from '../../../application/exercises/use-cases/UpdateExerciseUseCase';
import type { GetUltimasExecucoesValidasUseCase } from '../../../application/historico/use-cases/GetUltimasExecucoesValidasUseCase';
import type { ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';
import { ExerciseValidationError } from '../../../domain/exercises/errors/ExerciseValidationError';
import type { ExerciseRepository } from '../../../domain/exercises/repositories/ExerciseRepository';
import type { UltimaExecucaoValida } from '../../../domain/historico/repositories/HistoricoRepository';
import { gerarThumbMidia } from '../../../infrastructure/exercises/gerarThumbMidia';
import type { AppLogger } from '../../../infrastructure/logging/AppLogger';
import { invalidateMediaCache } from '../../shared/exerciseMedia';
import { translate, useLocale } from '../../shared/i18n';
import { useTabActive } from '../../shared/tabActivity';
import { exerciseNameLabel } from '../exerciseNameLabel';

import { useMidiaDoFormulario } from './useMidiaDoFormulario';

const semEspacosAMais = (nome: string) => nome.trim().replace(/\s+/g, ' ');

export interface ExerciseDraft {
  name: string;
  groupMuscle: string;
  category: string;
  equipment: string;
  mediaOnline: string;
  mediaLocal: string | null;
  musculoAlvo: string;
  movementPattern: string;
  executionType: string;
  primaryEquipment: string;
  secondaryEquipment: string;
}

export interface ExerciseCatalogControllerDependencies {
  createExercise: CreateExerciseUseCase;
  updateExercise: UpdateExerciseUseCase;
  deleteExercise: DeleteExerciseUseCase;
  listExercises: ListExercisesUseCase;
  getUltimasExecucoesValidas: GetUltimasExecucoesValidasUseCase;
  exerciseRepository: ExerciseRepository;
  /** `repararArquivosLocais` do repositório, a cada leitura do catálogo. */
  repararMidias?: () => Promise<string[]>;
  logger: AppLogger;
}

export interface ExerciseCatalogControllerState {
  draft: ExerciseDraft;
  exercises: ExercisePrimitives[];
  ultimosPesos: Map<string, UltimaExecucaoValida>;
  alternativas: ExercisePrimitives[];
  errorMessage: string | null;
  feedbackMessage: string | null;
  isLoading: boolean;
  isSubmitting: boolean;
  deletingId: string | null;
  editingExerciseId: string | null;
  onChangeField: (field: keyof ExerciseDraft, value: string) => void;
  onChangeMediaLocal: (value: string | null) => void;
  /** Uma mídia está sendo copiada para o formulário: salvar espera por ela. */
  midiaEmPreparo?: boolean;
  onIniciarPreparoDaMidia?: () => () => void;
  /** O formulário fechou sem perder o rascunho: deixa de esperar a mídia. */
  onEncerrarPreparoDaMidia?: () => void;
  onSubmit: () => Promise<void>;
  onSelectEdit: (exercise: ExercisePrimitives) => void;
  onCancelEdit: () => void;
  onDelete: (id: string) => Promise<void>;
  onAddAlternativa: (alternativaId: string) => Promise<void>;
  onRemoveAlternativa: (alternativaId: string) => Promise<void>;
  onViewHistorico: (exerciseId: string, exerciseName: string) => void;
}

const initialDraft: ExerciseDraft = {
  name: '',
  groupMuscle: '',
  category: '',
  equipment: '',
  mediaOnline: '',
  mediaLocal: null,
  musculoAlvo: '',
  movementPattern: '',
  executionType: '',
  primaryEquipment: '',
  secondaryEquipment: '',
};

export function useExerciseCatalogController(
  dependencies: ExerciseCatalogControllerDependencies,
  onViewHistorico: (exerciseId: string, exerciseName: string) => void
): ExerciseCatalogControllerState {
  const locale = useLocale();
  const [draft, setDraft] = useState<ExerciseDraft>(initialDraft);
  const [exercises, setExercises] = useState<ExercisePrimitives[]>([]);
  const [ultimosPesos, setUltimosPesos] = useState<Map<string, UltimaExecucaoValida>>(new Map());
  const [alternativas, setAlternativas] = useState<ExercisePrimitives[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editingExerciseId, setEditingExerciseId] = useState<string | null>(null);
  // O que o formulário carregou: a lista pode ser relida, e o catálogo atualizado, com ele aberto.
  const abertoRef = useRef<ExercisePrimitives | null>(null);
  const midiaLocalEscolhidaRef = useRef(false);
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const {
    escolher: escolherMidia, encerrarFormulario, repararArquivos, limparOrfas, salvarEdicao, salvarNovo, midiaEmPreparo, emPreparoRef, iniciarPreparo,
    encerrarPreparo,
  } = useMidiaDoFormulario(dependencies);

  useEffect(() => () => { if (feedbackTimer.current) clearTimeout(feedbackTimer.current); }, []);

  const showFeedback = useCallback((message: string) => {
    if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
    setFeedbackMessage(message);
    feedbackTimer.current = setTimeout(() => setFeedbackMessage(null), 2000);
  }, []);

  const applyExercises = (nextExercises: ExercisePrimitives[]) => {
    startTransition(() => {
      setExercises(nextExercises);
    });
  };

  const loadExercises = async () => {
    try {
      await repararArquivos();
      const [currentExercises, pesosMap] = await Promise.all([
        dependencies.listExercises.execute(),
        dependencies.getUltimasExecucoesValidas.execute(),
      ]);
      startTransition(() => {
        applyExercises(currentExercises);
        setUltimosPesos(pesosMap);
      });
      void limparOrfas();
    } catch (error) {
      dependencies.logger.error('exercise_catalog.load_failed', error);
      setErrorMessage(translate(locale, 'exercises.errors.load'));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadExercises();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadExercises é recriada a cada render; este efeito é só de montagem (roda 1x)
  }, []);

  // Keep-alive: a aba fica montada oculta; recarrega ao reativar para refletir
  // mudanças feitas em outras abas (ex.: últimos pesos após sessão).
  const tabActive = useTabActive();
  const firstActivationRef = useRef(true);
  useEffect(() => {
    if (!tabActive) return;
    if (firstActivationRef.current) {
      firstActivationRef.current = false; // load inicial do mount já cobre
      return;
    }
    void loadExercises();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadExercises é recriada a cada render; incluí-la recarregaria a cada render, não só ao reativar a aba
  }, [tabActive]);

  const onChangeField = (field: keyof ExerciseDraft, value: string) => {
    setDraft((currentDraft) => ({ ...currentDraft, [field]: value }));

    if (errorMessage) setErrorMessage(null);
    if (feedbackMessage) setFeedbackMessage(null);
  };

  // useCallback: são props do ExerciseCardRow (memoizado, via SectionList) —
  // identidade nova a cada render derrubaria o memo das linhas a cada tecla da busca.
  const onSelectEdit = useCallback((exercise: ExercisePrimitives) => {
    encerrarFormulario();
    abertoRef.current = exercise;
    midiaLocalEscolhidaRef.current = false;
    setEditingExerciseId(exercise.id);
    setDraft({
      name: exerciseNameLabel(exercise.name),
      groupMuscle: exercise.groupMuscles.join(', '),
      category: exercise.category,
      equipment: exercise.equipment ?? '',
      mediaOnline: exercise.mediaOnline ?? '',
      mediaLocal: exercise.mediaLocal ?? null,
      musculoAlvo: exercise.musculoAlvo.join(', '),
      movementPattern: exercise.movementPattern ?? '',
      executionType: exercise.executionType ?? '',
      primaryEquipment: exercise.primaryEquipment ?? '',
      secondaryEquipment: exercise.secondaryEquipment ?? '',
    });
    setErrorMessage(null);
    setFeedbackMessage(null);
    void dependencies.exerciseRepository.listAlternativas(exercise.id).then((exs) => {
      setAlternativas(exs.map((e) => e.toPrimitives()));
    });
  }, [dependencies.exerciseRepository, encerrarFormulario]);

  const onCancelEdit = () => {
    encerrarFormulario();
    setEditingExerciseId(null);
    setDraft(initialDraft);
    setAlternativas([]);
    setErrorMessage(null);
    setFeedbackMessage(null);
  };

  const onAddAlternativa = async (alternativaId: string) => {
    if (!editingExerciseId) return;
    await dependencies.exerciseRepository.addAlternativa(editingExerciseId, alternativaId);
    const updated = await dependencies.exerciseRepository.listAlternativas(editingExerciseId);
    setAlternativas(updated.map((e) => e.toPrimitives()));
  };

  const onRemoveAlternativa = async (alternativaId: string) => {
    if (!editingExerciseId) return;
    await dependencies.exerciseRepository.removeAlternativa(editingExerciseId, alternativaId);
    setAlternativas((prev) => prev.filter((e) => e.id !== alternativaId));
  };

  const onSubmit = async () => {
    if (emPreparoRef.current) return;
    setIsSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);

    // '__outro__' é sentinela do ChipPicker (clicou "Outro" mas não digitou nada).
    // Tratado como vazio para acionar a validação do domínio corretamente.
    const stripOutro = (value: string) => (value === '__outro__' ? '' : value);
    const toListOrUndefined = (value: string) => {
      const items = value.split(',').map((s) => s.trim()).filter(Boolean);
      return items.length > 0 ? items : undefined;
    };
    const executionType = stripOutro(draft.executionType);

    // O draft mantém groupMuscle como string com vírgulas (formato do multi-select);
    // o domínio recebe o array.
    const { groupMuscle: groupMuscleDraft, ...draftRest } = draft;
    // O formulário mostra o nome com acentos; se a pessoa não mexeu nele, o gravado fica como estava.
    const aberto = editingExerciseId ? abertoRef.current : null;
    const gravado = aberto?.name;
    const cleanDraft = {
      ...draftRest,
      name: gravado !== undefined && semEspacosAMais(draft.name) === exerciseNameLabel(gravado) ? gravado : draft.name,
      groupMuscles: toListOrUndefined(groupMuscleDraft) ?? [],
      category: stripOutro(draft.category),
      equipment: stripOutro(draft.equipment),
      mediaOnline: draft.mediaOnline.trim() || undefined,
      mediaLocal: draft.mediaLocal ?? undefined,
      musculoAlvo: toListOrUndefined(draft.musculoAlvo),
      movementPattern: stripOutro(draft.movementPattern) || undefined,
      primaryEquipment: stripOutro(draft.primaryEquipment) || undefined,
      secondaryEquipment: stripOutro(draft.secondaryEquipment) || undefined,
      executionType: (executionType || undefined) as 'Unilateral' | 'Bilateral' | 'Can Be Both' | undefined,
    };

    try {
      if (editingExerciseId) {
        const updated = await salvarEdicao({
          id: editingExerciseId,
          midia: cleanDraft.mediaLocal,
          midiaAoAbrir: aberto?.mediaLocal ?? null,
          gravar: (mediaLocal) => dependencies.updateExercise.execute({
            id: editingExerciseId,
            ...cleanDraft,
            mediaLocal,
            ...(aberto ? { aberto, midiaLocalEscolhida: midiaLocalEscolhidaRef.current } : {}),
          }),
          aoRealocar: (mediaLocal) => setDraft((d) => ({ ...d, mediaLocal })),
        });
        encerrarFormulario();
        // Mídia custom (galeria) já no caminho definitivo: regenera a thumb estática.
        if (updated.mediaLocal?.startsWith('file:')) {
          void gerarThumbMidia(editingExerciseId, updated.mediaLocal).then((u) => { if (u) invalidateMediaCache(u); });
        }
        startTransition(() => {
          setExercises((prev) => prev.map((e) => e.id === updated.id ? updated : e));
        });
        setEditingExerciseId(null);
        setDraft(initialDraft);
        showFeedback(translate(locale, 'exercises.feedback.updated', { nome: exerciseNameLabel(updated.name) }));
      } else {
        const created = await salvarNovo(() => dependencies.createExercise.execute(cleanDraft));
        encerrarFormulario();
        if (created.mediaLocal?.startsWith('file:')) {
          void gerarThumbMidia(created.id, created.mediaLocal).then((u) => { if (u) invalidateMediaCache(u); });
        }

        startTransition(() => {
          setExercises((prev) => [created, ...prev]);
        });
        setDraft(initialDraft);
        showFeedback(translate(locale, 'exercises.feedback.created', { nome: exerciseNameLabel(created.name) }));
      }
    } catch (error) {
      dependencies.logger.error('exercise_catalog.submit_failed', error, { draft });

      if (
        error instanceof ExerciseValidationError ||
        error instanceof DuplicateExerciseError ||
        error instanceof ExerciseNotFoundError
      ) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage(translate(locale, 'exercises.errors.save'));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const onDelete = useCallback(async (id: string) => {
    if (deletingId) return;
    setDeletingId(id);
    setErrorMessage(null);
    setFeedbackMessage(null);

    try {
      await dependencies.deleteExercise.execute(id);
      showFeedback(translate(locale, 'exercises.feedback.deleted'));

      startTransition(() => {
        setExercises((prev) => prev.filter((e) => e.id !== id));
      });

      if (editingExerciseId === id) {
        encerrarFormulario();
        setEditingExerciseId(null);
        setDraft(initialDraft);
      }
    } catch (error) {
      dependencies.logger.error('exercise_catalog.delete_failed', error, { id });
      setErrorMessage(translate(locale, 'exercises.errors.delete'));
    } finally {
      setDeletingId(null);
    }
  }, [deletingId, editingExerciseId, locale, showFeedback, encerrarFormulario, dependencies.deleteExercise, dependencies.logger]);

  return {
    draft,
    exercises,
    ultimosPesos,
    alternativas,
    errorMessage,
    feedbackMessage,
    isLoading,
    isSubmitting,
    deletingId,
    editingExerciseId,
    onChangeField,
    onChangeMediaLocal: (value: string | null) => {
      if (!escolherMidia(value)) return;
      midiaLocalEscolhidaRef.current = value !== null;
      setDraft((d) => ({ ...d, mediaLocal: value }));
    },
    midiaEmPreparo,
    onIniciarPreparoDaMidia: iniciarPreparo,
    onEncerrarPreparoDaMidia: encerrarPreparo,
    onSubmit,
    onSelectEdit,
    onCancelEdit,
    onDelete,
    onAddAlternativa,
    onRemoveAlternativa,
    onViewHistorico,
  };
}
