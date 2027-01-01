import { startTransition, useCallback, useEffect, useRef, useState } from 'react';

import { DuplicateTreinoError } from '../../../application/treinos/errors/DuplicateTreinoError';
import type { CreateTreinoUseCase } from '../../../application/treinos/use-cases/CreateTreinoUseCase';
import type { DeleteTreinoUseCase, ExcluirTreinoOpcoes } from '../../../application/treinos/use-cases/DeleteTreinoUseCase';
import type { DuplicarTreinoUseCase } from '../../../application/treinos/use-cases/DuplicarTreinoUseCase';
import type { ListTreinosUseCase } from '../../../application/treinos/use-cases/ListTreinosUseCase';
import type { SetTreinoArquivadoUseCase } from '../../../application/treinos/use-cases/SetTreinoArquivadoUseCase';
import { EsperaDaTransacaoEsgotadaError } from '../../../domain/shared/errors/EsperaDaTransacaoEsgotadaError';
import type { TreinoPrimitives } from '../../../domain/treinos/entities/Treino';
import { TreinoValidationError } from '../../../domain/treinos/errors/TreinoValidationError';
import type { AppLogger } from '../../../infrastructure/logging/AppLogger';
import { translate, useLocale } from '../../shared/i18n';
import { useTabActive } from '../../shared/tabActivity';
import type { TreinoResumo } from '../presenters/treinoCardMeta';

export interface TreinoDraft {
  name: string;
  objetivo: string;
}

export interface TreinoListControllerDependencies {
  createTreino: CreateTreinoUseCase;
  listTreinos: ListTreinosUseCase;
  setTreinoArquivado: SetTreinoArquivadoUseCase;
  onTreinosSincronizados: (listener: () => void) => () => void;
  deleteTreino: Pick<DeleteTreinoUseCase, 'execute'>;
  /** Para avisar, antes de excluir, que a sessão aberta do treino será descartada. */
  temSessaoEmAndamento?: (treinoId: string) => Promise<boolean>;
  duplicarTreino: DuplicarTreinoUseCase;
  countExerciciosByTreino: () => Promise<Record<string, number>>;
  /** Início da última sessão finalizada de cada treino; ausente = o cartão não mostra a data. */
  ultimaSessaoPorTreino?: () => Promise<Record<string, string>>;
  logger: AppLogger;
}

export interface TreinoListControllerState {
  draft: TreinoDraft;
  treinos: TreinoPrimitives[];
  treinosVazios: Set<string>;
  /** Quantos exercícios cada treino tem e quando foi feito pela última vez. */
  resumos?: Record<string, TreinoResumo>;
  errorMessage: string | null;
  feedbackMessage: string | null;
  isLoading: boolean;
  isSubmitting: boolean;
  deletingId: string | null;
  duplicandoId: string | null;
  arquivandoId: string | null;
  feedbackArquivo: { mensagem: string; erro: boolean } | null;
  onChangeField: (field: keyof TreinoDraft, value: string) => void;
  onSubmit: () => Promise<void>;
  onDelete: (id: string, opcoes?: ExcluirTreinoOpcoes) => Promise<void>;
  temSessaoEmAndamento?: (treinoId: string) => Promise<boolean>;
  onDuplicate: (id: string) => Promise<void>;
  onSetArquivado: (id: string, arquivado: boolean) => Promise<void>;
  onSelectTreino: (treino: TreinoPrimitives) => void;
  reload: () => Promise<void>;
}

const initialDraft: TreinoDraft = { name: '', objetivo: '' };

export function useTreinoListController(
  dependencies: TreinoListControllerDependencies,
  onSelectTreino: (treino: TreinoPrimitives) => void,
  onAfterMutation?: () => Promise<void>,
): TreinoListControllerState {
  const locale = useLocale();
  const [draft, setDraft] = useState<TreinoDraft>(initialDraft);
  const [treinos, setTreinos] = useState<TreinoPrimitives[]>([]);
  const [treinosVazios, setTreinosVazios] = useState<Set<string>>(new Set());
  const [resumos, setResumos] = useState<Record<string, TreinoResumo>>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [duplicandoId, setDuplicandoId] = useState<string | null>(null);
  const [arquivandoId, setArquivandoId] = useState<string | null>(null);
  const [feedbackArquivo, setFeedbackArquivo] = useState<TreinoListControllerState['feedbackArquivo']>(null);
  const leitura = useRef(0);

  const loadTreinos = useCallback(async () => {
    const atual = ++leitura.current;
    try {
      const [result, counts, ultimas] = await Promise.all([
        dependencies.listTreinos.execute(),
        dependencies.countExerciciosByTreino(),
        // A data é enfeite do cartão: se a leitura falhar, a lista abre sem ela.
        dependencies.ultimaSessaoPorTreino?.().catch((error) => {
          dependencies.logger.error('treino_list.ultima_sessao_failed', error);
          return {} as Record<string, string>;
        }) ?? Promise.resolve({} as Record<string, string>),
      ]);
      if (atual !== leitura.current) return;
      startTransition(() => {
        setTreinos(result);
        setTreinosVazios(new Set(result.filter((t) => !counts[t.id]).map((t) => t.id)));
        setResumos(Object.fromEntries(result.map((t) => [t.id, { exercicios: counts[t.id] ?? 0, ultimaSessao: ultimas[t.id] ?? null }])));
      });
    } catch (error) {
      dependencies.logger.error('treino_list.load_failed', error);
      if (atual === leitura.current) setErrorMessage(translate(locale, 'treinos.list.errors.load'));
    } finally {
      if (atual === leitura.current) setIsLoading(false);
    }
  }, [dependencies, locale]);

  useEffect(() => {
    void loadTreinos();
    return dependencies.onTreinosSincronizados(() => { void loadTreinos(); });
  }, [dependencies, loadTreinos]);

  // A aba fica montada escondida: a última sessão muda ao treinar ou ao excluir uma sessão na Evolução.
  const abaVisivel = useTabActive();
  const estavaVisivel = useRef(abaVisivel);
  useEffect(() => {
    if (abaVisivel && !estavaVisivel.current) void loadTreinos();
    estavaVisivel.current = abaVisivel;
  }, [abaVisivel, loadTreinos]);

  const onChangeField = (field: keyof TreinoDraft, value: string) => {
    setDraft((d) => ({ ...d, [field]: value }));
    if (errorMessage) setErrorMessage(null);
    if (feedbackMessage) setFeedbackMessage(null);
  };

  const onSubmit = async () => {
    setIsSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);

    try {
      const created = await dependencies.createTreino.execute({
        name: draft.name,
        objetivo: draft.objetivo || undefined,
      });
      setDraft(initialDraft);
      await loadTreinos();
      onSelectTreino(created);
    } catch (error) {
      dependencies.logger.error('treino_list.create_failed', error, { draft });

      if (error instanceof TreinoValidationError || error instanceof DuplicateTreinoError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage(translate(locale, 'treinos.list.errors.create'));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const onDelete = async (id: string, opcoes?: ExcluirTreinoOpcoes) => {
    if (deletingId) return;
    setDeletingId(id);
    setErrorMessage(null);
    setFeedbackMessage(null);

    try {
      await (opcoes ? dependencies.deleteTreino.execute(id, opcoes) : dependencies.deleteTreino.execute(id));
      setFeedbackMessage(translate(locale, 'treinos.list.feedback.excluido'));
      await loadTreinos();
      await onAfterMutation?.();
    } catch (error) {
      dependencies.logger.error('treino_list.delete_failed', error, { id });
      setErrorMessage(translate(locale, 'treinos.list.errors.delete'));
    } finally {
      setDeletingId(null);
    }
  };

  /** O estado só desabilita o botão no próximo render; um segundo toque antes disso criaria outra cópia. */
  const duplicandoRef = useRef(false);
  const onDuplicate = async (id: string) => {
    if (duplicandoRef.current) return;
    duplicandoRef.current = true;
    setDuplicandoId(id);
    setErrorMessage(null);
    setFeedbackMessage(null);

    try {
      const copia = await dependencies.duplicarTreino.execute(id);
      await loadTreinos();
      await onAfterMutation?.();
      onSelectTreino(copia);
    } catch (error) {
      dependencies.logger.error('treino_list.duplicate_failed', error, { id });
      const semVez = error instanceof EsperaDaTransacaoEsgotadaError;
      setErrorMessage(translate(locale, semVez ? 'sessao.errors.esperaEsgotada' : 'treinos.list.errors.duplicate'));
    } finally {
      duplicandoRef.current = false;
      setDuplicandoId(null);
    }
  };

  const onSetArquivado = async (id: string, arquivado: boolean) => {
    if (arquivandoId) return;
    setArquivandoId(id);
    setFeedbackArquivo(null);

    try {
      await dependencies.setTreinoArquivado.execute(id, arquivado);
      setTreinos((lista) => lista.map((treino) => treino.id === id ? { ...treino, arquivado } : treino));
      void loadTreinos();
      const chave = arquivado ? 'treinos.list.arquivo.arquivado' : 'treinos.list.arquivo.restaurado';
      setFeedbackArquivo({ mensagem: translate(locale, chave), erro: false });
    } catch (error) {
      dependencies.logger.error('treino_list.archive_failed', error, { id });
      setFeedbackArquivo({ mensagem: translate(locale, 'treinos.list.arquivo.erro'), erro: true });
    } finally {
      setArquivandoId(null);
    }
  };

  return {
    draft,
    treinos,
    treinosVazios,
    resumos,
    errorMessage,
    feedbackMessage,
    isLoading,
    isSubmitting,
    deletingId,
    duplicandoId,
    arquivandoId,
    feedbackArquivo,
    onChangeField,
    onSubmit,
    onDelete,
    temSessaoEmAndamento: dependencies.temSessaoEmAndamento,
    onDuplicate,
    onSetArquivado,
    onSelectTreino,
    reload: loadTreinos,
  };
}
