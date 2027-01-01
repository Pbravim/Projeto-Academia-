import { startTransition, useEffect, useMemo, useRef, useState } from 'react';

import type { DeleteRegistroPesoUseCase } from '../../../application/peso/use-cases/DeleteRegistroPesoUseCase';
import type { ListRegistrosPesoUseCase } from '../../../application/peso/use-cases/ListRegistrosPesoUseCase';
import type { RegistrarPesoUseCase } from '../../../application/peso/use-cases/RegistrarPesoUseCase';
import type { UpdateRegistroPesoUseCase } from '../../../application/peso/use-cases/UpdateRegistroPesoUseCase';
import type { RegistroPesoPrimitives } from '../../../domain/peso/entities/RegistroPeso';
import { DataFuturaError } from '../../../domain/peso/errors/DataFuturaError';
import { PesoValidationError } from '../../../domain/peso/errors/PesoValidationError';
import { RegistroPesoNotFoundError } from '../../../domain/peso/errors/RegistroPesoNotFoundError';
import { chaveDiaLocal, dataDoDia, periodoInicialComDados, type PeriodoPeso, valoresPorDia } from '../../../domain/peso/estatisticasPeso';
import type { AppLogger } from '../../../infrastructure/logging/AppLogger';
import { parseDecimalInput } from '../../../shared/utils/parseDecimalInput';
import { translate, useLocale } from '../../shared/i18n';
import { buildPesoEvolucaoViewModel, type PesoEvolucaoViewModel } from '../presenters/buildPesoEvolucaoViewModel';
import { buildPesoViewModel, type PesoNaLinhaDoTempo, type PesoViewModel } from '../presenters/buildPesoViewModel';

export interface PesoControllerDependencies {
  registrarPeso: RegistrarPesoUseCase;
  listRegistrosPeso: ListRegistrosPesoUseCase;
  deleteRegistroPeso: DeleteRegistroPesoUseCase;
  /** Opcional: sem ele a tela não oferece edição. */
  updateRegistroPeso?: UpdateRegistroPesoUseCase;
  /** Pesos das avaliações publicadas pelo personal, só para leitura. Ausente = só o registro do aluno. */
  pesosDoPersonal?: () => Promise<{ id: string; dataRegistro: string; pesoKg: number }[]>;
  /** As avaliações são por conta: avisa quando a sessão muda, para a tela reler. */
  aoMudarConta?: (ouvinte: () => void) => () => void;
  logger: AppLogger;
}

export interface PesoControllerState {
  viewModel: PesoViewModel;
  pesoKgInput: string;
  observacaoInput: string;
  selectedDate: Date;
  errorMessage: string | null;
  feedbackMessage: string | null;
  isLoading: boolean;
  isSubmitting: boolean;
  deletingId: string | null;
  onChangePesoKg: (value: string) => void;
  onChangeObservacao: (value: string) => void;
  onChangeDate: (date: Date) => void;
  onSubmit: () => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  // Campos opcionais: os testes antigos montam este estado literal sem eles.
  evolucao?: PesoEvolucaoViewModel;
  onChangePeriodo?: (periodo: PeriodoPeso) => void;
  /** Id do registro em edição no formulário; `null` = formulário de registro novo. */
  editingId?: string | null;
  onStartEdit?: (id: string) => void;
  onCancelEdit?: () => void;
}

export function parsePesoInput(input: string): number {
  return parseDecimalInput(input);
}

export function usePesoController(dependencies: PesoControllerDependencies): PesoControllerState {
  const locale = useLocale();
  const [registros, setRegistros] = useState<RegistroPesoPrimitives[]>([]);
  const [doPersonal, setDoPersonal] = useState<{ id: string; dataRegistro: string; pesoKg: number }[]>([]);
  const [pesoKgInput, setPesoKgInput] = useState('');
  const [observacaoInput, setObservacaoInput] = useState('');
  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date());
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  // Enquanto a pessoa não escolhe, o período é o primeiro que tem pesagem.
  const [periodoEscolhido, setPeriodo] = useState<PeriodoPeso | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const pedidoDoPersonal = useRef(0);

  const loadRegistros = async () => {
    try {
      const lista = await dependencies.listRegistrosPeso.execute();
      startTransition(() => setRegistros(lista));
    } catch (error) {
      dependencies.logger.error('peso.load_failed', error);
      setErrorMessage(translate(locale, 'peso.feedback.loadFailed'));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadRegistros();
    // As avaliações vêm do servidor: chegam depois, sem segurar o registro local, e a falha não vira erro na tela.
    const carregarDoPersonal = () => {
      const pedido = ++pedidoDoPersonal.current;
      dependencies.pesosDoPersonal?.().then(
        // Resposta de um pedido antigo (outra conta, por exemplo) não entra.
        (pesos) => { if (pedido === pedidoDoPersonal.current) startTransition(() => setDoPersonal(pesos)); },
        (error: unknown) => dependencies.logger.error('peso.do_personal_failed', error),
      );
    };
    carregarDoPersonal();
    // Troca de conta: o que estava na tela era de outra pessoa.
    return dependencies.aoMudarConta?.(() => { setDoPersonal([]); void loadRegistros(); carregarDoPersonal(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadRegistros é recriada a cada render; este efeito é só de montagem (roda 1x)
  }, []);

  const onChangePesoKg = (value: string) => {
    setPesoKgInput(value);
    if (errorMessage) setErrorMessage(null);
    if (feedbackMessage) setFeedbackMessage(null);
  };

  const onChangeObservacao = (value: string) => {
    setObservacaoInput(value);
  };

  const limparFormulario = () => {
    setPesoKgInput('');
    setObservacaoInput('');
    setSelectedDate(new Date());
    setEditingId(null);
  };

  const onStartEdit = (id: string) => {
    const registro = registros.find((r) => r.id === id);
    if (!registro) return;
    setEditingId(id);
    setPesoKgInput(String(registro.pesoKg));
    setObservacaoInput(registro.observacao ?? '');
    setSelectedDate(new Date(registro.dataRegistro));
    setErrorMessage(null);
    setFeedbackMessage(null);
  };

  const onCancelEdit = () => {
    limparFormulario();
    setErrorMessage(null);
  };

  const onSubmit = async () => {
    setIsSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);

    try {
      const pesoKg = parsePesoInput(pesoKgInput);
      if (editingId !== null && dependencies.updateRegistroPeso) {
        await dependencies.updateRegistroPeso.execute({
          id: editingId, pesoKg, observacao: observacaoInput, dataRegistro: selectedDate,
        });
        setFeedbackMessage(translate(locale, 'peso.feedback.updated'));
      } else {
        await dependencies.registrarPeso.execute({ pesoKg, observacao: observacaoInput || undefined, dataRegistro: selectedDate });
        setFeedbackMessage(translate(locale, 'peso.feedback.saved'));
      }
      limparFormulario();
      await loadRegistros();
    } catch (error) {
      dependencies.logger.error('peso.submit_failed', error);
      if (error instanceof PesoValidationError) {
        setErrorMessage(error.message);
      } else if (error instanceof DataFuturaError) {
        setErrorMessage(translate(locale, 'peso.feedback.dataFutura'));
      } else if (error instanceof RegistroPesoNotFoundError) {
        // O registro sumiu (apagado por sync): sai da edição em vez de falhar a cada tentativa.
        limparFormulario();
        setErrorMessage(translate(locale, 'peso.feedback.saveFailed'));
        await loadRegistros();
      } else {
        setErrorMessage(translate(locale, 'peso.feedback.saveFailed'));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const onDelete = async (id: string) => {
    if (deletingId) return;
    setDeletingId(id);
    setErrorMessage(null);
    setFeedbackMessage(null);

    try {
      await dependencies.deleteRegistroPeso.execute(id);
      if (editingId === id) limparFormulario();
      setFeedbackMessage(translate(locale, 'peso.feedback.deleted'));
      await loadRegistros();
    } catch (error) {
      dependencies.logger.error('peso.delete_failed', error, { id });
      setErrorMessage(translate(locale, 'peso.feedback.deleteFailed'));
    } finally {
      setDeletingId(null);
    }
  };

  // Registro do aluno e avaliações do personal numa linha do tempo só, da mais nova para a mais antiga.
  const linhaDoTempo = useMemo<PesoNaLinhaDoTempo[]>(() => (doPersonal.length === 0 ? registros : [
    ...registros,
    ...doPersonal.map((peso) => ({ ...peso, observacao: translate(locale, 'peso.doPersonal'), doPersonal: true as const })),
  ].sort((a, b) => b.dataRegistro.localeCompare(a.dataRegistro))), [registros, doPersonal, locale]);
  const viewModel = useMemo(() => buildPesoViewModel(linhaDoTempo, locale), [linhaDoTempo, locale]);
  // "Hoje" vem da chave do dia: com a aba montada de um dia para o outro, o memo é refeito na virada.
  const hojeKey = chaveDiaLocal(new Date());
  const periodo = useMemo(
    () => periodoEscolhido ?? periodoInicialComDados(valoresPorDia(linhaDoTempo), dataDoDia(hojeKey)),
    [periodoEscolhido, linhaDoTempo, hojeKey],
  );
  const evolucao = useMemo(
    () => buildPesoEvolucaoViewModel(linhaDoTempo, periodo, dataDoDia(hojeKey), locale),
    [linhaDoTempo, periodo, locale, hojeKey],
  );

  return {
    viewModel,
    pesoKgInput,
    observacaoInput,
    selectedDate,
    errorMessage,
    feedbackMessage,
    isLoading,
    isSubmitting,
    deletingId,
    onChangePesoKg,
    onChangeObservacao,
    onChangeDate: setSelectedDate,
    onSubmit,
    onDelete,
    evolucao,
    onChangePeriodo: setPeriodo,
    editingId,
    onStartEdit: dependencies.updateRegistroPeso ? onStartEdit : undefined,
    onCancelEdit,
  };
}
