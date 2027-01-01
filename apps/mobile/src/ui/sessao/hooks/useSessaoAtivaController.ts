import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { ListExercisesUseCase } from '../../../application/exercises/use-cases/ListExercisesUseCase';
import { ExercicioJaNaSessaoError } from '../../../application/sessoes/errors/ExercicioJaNaSessaoError';
import type { AddExercicioASessaoUseCase } from '../../../application/sessoes/use-cases/AddExercicioASessaoUseCase';
import type { CancelarSessaoUseCase } from '../../../application/sessoes/use-cases/CancelarSessaoUseCase';
import type { DeleteSerieUseCase } from '../../../application/sessoes/use-cases/DeleteSerieUseCase';
import type { FinalizarSessaoUseCase } from '../../../application/sessoes/use-cases/FinalizarSessaoUseCase';
import type { DecisaoFinalizacao, GetDecisaoFinalizacaoUseCase } from '../../../application/sessoes/use-cases/GetDecisaoFinalizacaoUseCase';
import type { GetSessaoDetalheUseCase, SessaoDetalhe } from '../../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import type { RegistrarSegmentoInput, RegistrarSegmentoUseCase } from '../../../application/sessoes/use-cases/RegistrarSegmentoUseCase';
import type { RegistrarSerieInput, RegistrarSerieUseCase } from '../../../application/sessoes/use-cases/RegistrarSerieUseCase';
import type { RemoverSegmentoUseCase } from '../../../application/sessoes/use-cases/RemoverSegmentoUseCase';
import type { RestaurarSerieUseCase } from '../../../application/sessoes/use-cases/RestaurarSerieUseCase';
import type { SubstituirExercicioSessaoUseCase } from '../../../application/sessoes/use-cases/SubstituirExercicioSessaoUseCase';
import type { SugerirProgressaoUseCase,SugestaoProgressao } from '../../../application/sessoes/use-cases/SugerirProgressaoUseCase';
import type { CandidatoSubstituto,SugerirSubstitutosUseCase } from '../../../application/sessoes/use-cases/SugerirSubstitutosUseCase';
import type { ToggleExercicioRealizadoUseCase } from '../../../application/sessoes/use-cases/ToggleExercicioRealizadoUseCase';
import type { UpdateSerieInput, UpdateSerieUseCase } from '../../../application/sessoes/use-cases/UpdateSerieUseCase';
import { cargaGravada } from '../../../domain/exercises/cargaOpcional';
import type { ExercisePrimitives } from '../../../domain/exercises/entities/Exercise';
import type { SessaoExercicioPrimitives,SubstituicaoMotivo } from '../../../domain/sessoes/entities/SessaoExercicio';
import type { SessaoTreinoPrimitives } from '../../../domain/sessoes/entities/SessaoTreino';
import { SessaoValidationError } from '../../../domain/sessoes/errors/SessaoValidationError';
import type { AppLogger } from '../../../infrastructure/logging/AppLogger';
import { translate, useLocale } from '../../shared/i18n';

import { type ExclusaoPendente, useSeriesApagadas } from './useSeriesApagadas';

export interface SessaoAtivaControllerDependencies {
  getSessaoDetalhe: GetSessaoDetalheUseCase;
  registrarSerie: RegistrarSerieUseCase;
  registrarSegmento: RegistrarSegmentoUseCase;
  removerSegmento: RemoverSegmentoUseCase;
  deleteSerie: DeleteSerieUseCase;
  restaurarSerie?: RestaurarSerieUseCase;
  updateSerie: UpdateSerieUseCase;
  toggleExercicioRealizado: ToggleExercicioRealizadoUseCase;
  addExercicioASessao: AddExercicioASessaoUseCase;
  finalizarSessao: FinalizarSessaoUseCase;
  getDecisaoFinalizacao: GetDecisaoFinalizacaoUseCase;
  cancelarSessao: CancelarSessaoUseCase;
  sugerirProgressao: SugerirProgressaoUseCase;
  sugerirSubstitutos: SugerirSubstitutosUseCase;
  substituirExercicio: SubstituirExercicioSessaoUseCase;
  listExercises: ListExercisesUseCase;
  atualizarMetodoSessaoExercicio: (sessaoExercicioId: string, metodo: SessaoExercicioPrimitives['metodo']) => Promise<void>;
  logger: AppLogger;
}

export interface SessaoAtivaControllerState {
  detalhe: SessaoDetalhe | null;
  sugestoes: Record<string, SugestaoProgressao | null>;
  availableExercises: ExercisePrimitives[];
  /** Catálogo do sheet "adicionar exercício" ainda sendo lido. */
  exerciciosCarregando?: boolean;
  showAddExercise: boolean;
  errorMessage: string | null;
  feedbackMessage: string | null;
  isFinalizing: boolean;
  isCanceling: boolean;
  temSerieValida: boolean;
  candidatosSubstituicao: CandidatoSubstituto[];
  sessaoExercicioSubstituindo: string | null;
  /** `false` se a série não foi gravada. */
  onRegistrarSerie: (input: RegistrarSerieInput) => Promise<boolean | void>;
  /** `false` se alguma série falhou; as gravadas antes dela já estão em `detalhe`. */
  onRegistrarSeriesEmLote: (inputs: RegistrarSerieInput[]) => Promise<boolean | void>;
  /** `true` em sucesso — os chamadores (form inline de degrau) só fecham/limpam quando `true`. */
  onRegistrarSegmento: (input: RegistrarSegmentoInput) => Promise<boolean>;
  onRemoverSegmento: (segmentoId: string) => Promise<void>;
  onDeleteSerie: (serieId: string) => Promise<void>;
  onDeleteSeries: (serieIds: string[]) => Promise<void>;
  exclusoesPendentes?: ExclusaoPendente[];
  onDesfazerExclusao?: (id: string) => Promise<void>;
  onUpdateSerie: (input: UpdateSerieInput) => Promise<void>;
  onToggleRealizado: (sessaoExercicioId: string) => Promise<void>;
  onToggleRealizadoGrupo: (sessaoExercicioIds: string[]) => Promise<void>;
  onAddExercicio: (exercicioId: string) => Promise<void>;
  onToggleShowAddExercise: () => void;
  onFinalizar: () => Promise<void>;
  onCancelar: () => Promise<void>;
  onAbrirSubstituicao: (sessaoExercicioId: string) => Promise<void>;
  onConfirmarSubstituicao: (novoExercicioId: string, motivo: SubstituicaoMotivo | null) => Promise<void>;
  onFecharSubstituicao: () => void;
  onAtualizarMetodo: (sessaoExercicioId: string, metodo: SessaoExercicioPrimitives['metodo']) => Promise<void>;
}

export function useSessaoAtivaController(
  sessao: SessaoTreinoPrimitives,
  dependencies: SessaoAtivaControllerDependencies,
  onFinalizado: (detalhe: SessaoDetalhe, decisao: DecisaoFinalizacao) => void,
  onCancelado: () => void
): SessaoAtivaControllerState {
  const locale = useLocale();
  const [detalhe, setDetalhe] = useState<SessaoDetalhe | null>(null);
  const [sugestoes, setSugestoes] = useState<Record<string, SugestaoProgressao | null>>({});
  const [allExercises, setAllExercises] = useState<ExercisePrimitives[]>([]);
  const [showAddExercise, setShowAddExercise] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [isFinalizing, setIsFinalizing] = useState(false);
  const [isCanceling, setIsCanceling] = useState(false);
  const [candidatosSubstituicao, setCandidatosSubstituicao] = useState<CandidatoSubstituto[]>([]);
  const [sessaoExercicioSubstituindo, setSessaoExercicioSubstituindo] = useState<string | null>(null);

  // Lazy: o catálogo completo (500+ linhas × 3 JSON.parse cada) só é carregado
  // na primeira abertura do sheet "adicionar exercício" — não no mount de toda
  // sessão, que é o caminho mais quente do app.
  const exercisesLoadedRef = useRef(false);
  const [exerciciosCarregando, setExerciciosCarregando] = useState(false);
  const ensureExercisesLoaded = () => {
    if (exercisesLoadedRef.current) return;
    exercisesLoadedRef.current = true;
    setExerciciosCarregando(true);
    dependencies.listExercises
      .execute()
      .then(setAllExercises)
      .catch((error: unknown) => {
        // Sem isto a falha ficava muda e o sheet nunca mais tentava carregar.
        exercisesLoadedRef.current = false;
        dependencies.logger.error('sessao_ativa.load_exercicios_failed', error);
      })
      .finally(() => setExerciciosCarregando(false));
  };

  const loadDetalhe = useCallback(async () => {
    try {
      const d = await dependencies.getSessaoDetalhe.execute(sessao.id);
      setDetalhe(d);

      const inputs = d.exercicios.map(({ sessaoExercicio: se }) => ({
        exercicioId: se.exercicioId,
        execucoesRecomendadas: se.execucoesRecomendadas,
        cargaPadrao: se.cargaPadrao,
        trackingType: se.trackingTypeSnapshot,
      }));
      const sugestaoMap = await dependencies.sugerirProgressao.executeLote(inputs);
      const sugestoesEntries = d.exercicios.map(({ sessaoExercicio: se }) => [
        se.id,
        sugestaoMap.get(se.exercicioId) ?? null,
      ] as const);
      setSugestoes(Object.fromEntries(sugestoesEntries));
    } catch (error) {
      dependencies.logger.error('sessao_ativa.load_failed', error);
      setErrorMessage(translate(locale, 'sessao.errors.load'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dependencies é um objeto novo a cada render do pai; incluí-lo recriaria loadDetalhe e refaria o fetch a cada render, apagando o que o usuário digitou na série em andamento
  }, [sessao.id, locale]);

  useEffect(() => {
    void loadDetalhe();
  }, [loadDetalhe]);

  const sessionExerciseIds = useMemo(
    () => new Set(detalhe?.exercicios.map((e) => e.sessaoExercicio.exercicioId)),
    [detalhe],
  );
  const availableExercises = useMemo(
    () => allExercises.filter((e) => !sessionExerciseIds.has(e.id)),
    [allExercises, sessionExerciseIds],
  );

  const temSerieValida = detalhe?.exercicios.some((ex) => ex.series.length > 0) ?? false;

  // Updates incrementais: recarregar a sessão inteira (detalhe + sugestões em
  // lote) a cada série registrada/removida deixava o registro visivelmente
  // lento em treinos longos. Só operações raras (adicionar/substituir
  // exercício, trocar técnica) continuam com reload completo.
  const patchExercicios = (
    ids: Set<string>,
    patch: (ex: SessaoDetalhe['exercicios'][number]) => SessaoDetalhe['exercicios'][number],
  ) => {
    setDetalhe((prev) =>
      prev === null
        ? prev
        : { ...prev, exercicios: prev.exercicios.map((ex) => (ids.has(ex.sessaoExercicio.id) ? patch(ex) : ex)) },
    );
  };

  // Espelha RegistrarSerieUseCase.atualizarCargaSeNecessario para o snapshot local.
  const novaCargaPadrao = (
    se: { exercicioId: string; trackingTypeSnapshot: string; execucoesRecomendadas: number | null; cargaPadrao: number | null },
    input: RegistrarSerieInput,
  ): number | null => {
    const cargaKg = cargaGravada(se.trackingTypeSnapshot, se.exercicioId, input.cargaKg);
    if (input.repeticoes == null || cargaKg == null) return null;
    if (se.execucoesRecomendadas == null) return null;
    if (input.repeticoes < se.execucoesRecomendadas) return null;
    if (se.cargaPadrao != null && cargaKg <= se.cargaPadrao) return null;
    return cargaKg;
  };

  const refreshSugestao = async (se: { id: string; exercicioId: string; trackingTypeSnapshot: string; execucoesRecomendadas: number | null; cargaPadrao: number | null }, cargaAtualizada: number | null) => {
    try {
      const map = await dependencies.sugerirProgressao.executeLote([
        {
          exercicioId: se.exercicioId,
          execucoesRecomendadas: se.execucoesRecomendadas,
          cargaPadrao: cargaAtualizada ?? se.cargaPadrao,
          trackingType: se.trackingTypeSnapshot,
        },
      ]);
      setSugestoes((prev) => ({ ...prev, [se.id]: map.get(se.exercicioId) ?? null }));
    } catch (error) {
      dependencies.logger.error('sessao_ativa.refresh_sugestao_failed', error);
    }
  };

  const onRegistrarSerie = async (input: RegistrarSerieInput): Promise<boolean> => {
    setErrorMessage(null);
    try {
      const nova = await dependencies.registrarSerie.execute(input);
      const alvo = detalhe?.exercicios.find((ex) => ex.sessaoExercicio.id === input.sessaoExercicioId);
      const carga = alvo ? novaCargaPadrao(alvo.sessaoExercicio, input) : null;
      patchExercicios(new Set([input.sessaoExercicioId]), (ex) => ({
        ...ex,
        series: [...ex.series, nova],
        sessaoExercicio: carga != null ? { ...ex.sessaoExercicio, cargaPadrao: carga } : ex.sessaoExercicio,
      }));
      if ((input.segmentos?.length ?? 0) > 0) {
        // O use case cria os degraus junto com a série-mãe, mas retorna só a mãe
        // (sem os ids gerados dos segmentos) — recarrega para trazê-los completos.
        // A mãe já entrou no estado: se a releitura falhar, a série gravada continua à vista.
        await loadDetalhe();
      } else if (alvo) void refreshSugestao(alvo.sessaoExercicio, carga);
      return true;
    } catch (error) {
      dependencies.logger.error('sessao_ativa.registrar_serie_failed', error);
      if (error instanceof SessaoValidationError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage(translate(locale, 'sessao.errors.registrarSerie'));
      }
      return false;
    }
  };

  const onRegistrarSeriesEmLote = async (pedidas: RegistrarSerieInput[]): Promise<boolean> => {
    setErrorMessage(null);
    // Uma de cada vez: a ordem de cada série sai da maior já gravada, e as cargas do lote podem ser diferentes.
    const novas: Awaited<ReturnType<RegistrarSerieUseCase['execute']>>[] = [];
    try {
      for (const input of pedidas) novas.push(await dependencies.registrarSerie.execute(input));
    } catch (error) {
      dependencies.logger.error('sessao_ativa.registrar_series_lote_failed', error);
      setErrorMessage(translate(locale, 'sessao.errors.registrarSeries'));
    }
    // Com falha no meio, as que entraram no banco aparecem na tela: tentar de novo grava só o resto.
    if (novas.length > 0) await mostrarSeriesDoLote(pedidas.slice(0, novas.length), novas);
    return novas.length === pedidas.length;
  };

  const mostrarSeriesDoLote = async (inputs: RegistrarSerieInput[], novas: Awaited<ReturnType<RegistrarSerieUseCase['execute']>>[]) => {
    const porExercicio = new Map<string, typeof novas>();
    inputs.forEach((input, i) => {
      const lista = porExercicio.get(input.sessaoExercicioId) ?? [];
      lista.push(novas[i]);
      porExercicio.set(input.sessaoExercicioId, lista);
    });
    const cargaPorExercicio = new Map<string, number>();
    for (const input of inputs) {
      const alvo = detalhe?.exercicios.find((ex) => ex.sessaoExercicio.id === input.sessaoExercicioId);
      if (!alvo) continue;
      const base = { ...alvo.sessaoExercicio, cargaPadrao: cargaPorExercicio.get(input.sessaoExercicioId) ?? alvo.sessaoExercicio.cargaPadrao };
      const carga = novaCargaPadrao(base, input);
      if (carga != null) cargaPorExercicio.set(input.sessaoExercicioId, carga);
    }
    patchExercicios(new Set(porExercicio.keys()), (ex) => ({
      ...ex,
      series: [...ex.series, ...(porExercicio.get(ex.sessaoExercicio.id) ?? [])],
      sessaoExercicio: cargaPorExercicio.has(ex.sessaoExercicio.id)
        ? { ...ex.sessaoExercicio, cargaPadrao: cargaPorExercicio.get(ex.sessaoExercicio.id)! }
        : ex.sessaoExercicio,
    }));
    // Os degraus só vêm na releitura. As séries já entraram no estado acima: se ela falhar, repetir não as grava de novo.
    if (inputs.some((input) => (input.segmentos?.length ?? 0) > 0)) {
      await loadDetalhe();
      return;
    }
    for (const id of porExercicio.keys()) {
      const alvo = detalhe?.exercicios.find((ex) => ex.sessaoExercicio.id === id);
      if (alvo) void refreshSugestao(alvo.sessaoExercicio, cargaPorExercicio.get(id) ?? null);
    }
  };

  const removerSeriesDoEstado = (serieIds: Set<string>) => {
    setDetalhe((prev) =>
      prev === null
        ? prev
        : {
            ...prev,
            exercicios: prev.exercicios.map((ex) =>
              ex.series.some((s) => serieIds.has(s.id))
                ? { ...ex, series: ex.series.filter((s) => !serieIds.has(s.id)) }
                : ex,
            ),
          },
    );
  };

  const exclusoes = useSeriesApagadas({
    restaurar: async (serie) => { await dependencies.restaurarSerie?.execute(serie); },
    onRestaurada: (series) => {
      const ids = new Set(series.map((s) => s.id));
      patchExercicios(new Set(series.map((s) => s.sessaoExercicioId)), (ex) => ({
        ...ex,
        series: [
          ...ex.series.filter((s) => !ids.has(s.id)),
          ...series.filter((s) => s.sessaoExercicioId === ex.sessaoExercicio.id),
        ].sort((a, b) => a.ordem - b.ordem),
      }));
    },
    onErro: (error) => dependencies.logger.error('sessao_ativa.restaurar_serie_failed', error),
  });

  /** Retrato das séries tirado ANTES de apagar — é o que o "Desfazer" regrava. */
  const retratoDasSeries = (serieIds: string[]) => (dependencies.restaurarSerie
    ? (detalhe?.exercicios ?? []).flatMap((ex) => ex.series).filter((s) => serieIds.includes(s.id))
    : []);

  const onDeleteSerie = async (serieId: string) => {
    setErrorMessage(null);
    const retrato = retratoDasSeries([serieId]);
    try {
      await dependencies.deleteSerie.execute(serieId);
      removerSeriesDoEstado(new Set([serieId]));
      exclusoes.registrar(retrato);
    } catch (error) {
      dependencies.logger.error('sessao_ativa.delete_serie_failed', error);
      setErrorMessage(translate(locale, 'sessao.errors.removerSerie'));
    }
  };

  const onDeleteSeries = async (serieIds: string[]) => {
    setErrorMessage(null);
    const retrato = retratoDasSeries(serieIds);
    try {
      await Promise.all(serieIds.map((id) => dependencies.deleteSerie.execute(id)));
      removerSeriesDoEstado(new Set(serieIds));
      exclusoes.registrar(retrato);
    } catch (error) {
      dependencies.logger.error('sessao_ativa.delete_series_failed', error);
      setErrorMessage(translate(locale, 'sessao.errors.removerSeries'));
    }
  };

  const onToggleRealizado = async (sessaoExercicioId: string) => {
    setErrorMessage(null);
    try {
      await dependencies.toggleExercicioRealizado.execute(sessaoExercicioId);
      patchExercicios(new Set([sessaoExercicioId]), (ex) => ({
        ...ex,
        sessaoExercicio: { ...ex.sessaoExercicio, realizado: !ex.sessaoExercicio.realizado },
      }));
    } catch (error) {
      dependencies.logger.error('sessao_ativa.toggle_realizado_failed', error);
      setErrorMessage(translate(locale, 'sessao.errors.atualizarExercicio'));
    }
  };

  const onToggleRealizadoGrupo = async (sessaoExercicioIds: string[]) => {
    setErrorMessage(null);
    try {
      await Promise.all(sessaoExercicioIds.map((id) => dependencies.toggleExercicioRealizado.execute(id)));
      patchExercicios(new Set(sessaoExercicioIds), (ex) => ({
        ...ex,
        sessaoExercicio: { ...ex.sessaoExercicio, realizado: !ex.sessaoExercicio.realizado },
      }));
    } catch (error) {
      dependencies.logger.error('sessao_ativa.toggle_realizado_grupo_failed', error);
      setErrorMessage(translate(locale, 'sessao.errors.atualizarExercicios'));
    }
  };

  const onAddExercicio = async (exercicioId: string) => {
    setErrorMessage(null);
    try {
      await dependencies.addExercicioASessao.execute({ sessaoId: sessao.id, exercicioId });
      setShowAddExercise(false);
      await loadDetalhe();
    } catch (error) {
      dependencies.logger.error('sessao_ativa.add_exercicio_failed', error);
      if (error instanceof ExercicioJaNaSessaoError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage(translate(locale, 'sessao.errors.adicionarExercicio'));
      }
    }
  };

  const onFinalizar = async () => {
    setIsFinalizing(true);
    setErrorMessage(null);
    try {
      await dependencies.finalizarSessao.execute(sessao.id);

      // A decisao (D6) e uma etapa opcional apos a sessao ja finalizada: uma falha
      // aqui nao pode prender o aluno numa sessao encerrada — cai em 'nenhuma' e loga.
      let decisao: DecisaoFinalizacao = { tipo: 'nenhuma' };
      try {
        decisao = await dependencies.getDecisaoFinalizacao.execute(sessao.id);
      } catch (decisaoError) {
        dependencies.logger.error('sessao_ativa.get_decisao_failed', decisaoError);
      }

      const detalheCompleto = await dependencies.getSessaoDetalhe.execute(sessao.id);
      onFinalizado(detalheCompleto, decisao);
    } catch (error) {
      dependencies.logger.error('sessao_ativa.finalizar_failed', error);
      setErrorMessage(translate(locale, 'sessao.errors.finalizar'));
      setIsFinalizing(false);
    }
  };

  const onCancelar = async () => {
    setIsCanceling(true);
    setErrorMessage(null);
    try {
      await dependencies.cancelarSessao.execute(sessao.id);
      onCancelado();
    } catch (error) {
      dependencies.logger.error('sessao_ativa.cancelar_failed', error);
      setErrorMessage(translate(locale, 'sessao.errors.cancelar'));
    } finally {
      setIsCanceling(false);
    }
  };

  const onAbrirSubstituicao = async (sessaoExercicioId: string) => {
    setSessaoExercicioSubstituindo(sessaoExercicioId);
    setCandidatosSubstituicao([]);
    try {
      const candidatos = await dependencies.sugerirSubstitutos.execute(sessaoExercicioId);
      setCandidatosSubstituicao(candidatos);
    } catch (error) {
      dependencies.logger.error('sessao_ativa.sugerir_substitutos_failed', error);
      setErrorMessage(translate(locale, 'sessao.errors.carregarSubstitutos'));
    }
  };

  const onConfirmarSubstituicao = async (novoExercicioId: string, motivo: SubstituicaoMotivo | null) => {
    if (!sessaoExercicioSubstituindo) return;
    setErrorMessage(null);
    try {
      await dependencies.substituirExercicio.execute({
        sessaoExercicioId: sessaoExercicioSubstituindo,
        novoExercicioId,
        motivo,
      });
      // A substituição apaga as séries: restaurar depois as anexaria ao exercício novo.
      exclusoes.descartarDoExercicio(sessaoExercicioSubstituindo);
      setSessaoExercicioSubstituindo(null);
      setCandidatosSubstituicao([]);
      await loadDetalhe();
    } catch (error) {
      dependencies.logger.error('sessao_ativa.substituir_exercicio_failed', error);
      setErrorMessage(translate(locale, 'sessao.errors.substituir'));
    }
  };

  const onFecharSubstituicao = () => {
    setSessaoExercicioSubstituindo(null);
    setCandidatosSubstituicao([]);
  };

  const onRegistrarSegmento = async (input: RegistrarSegmentoInput): Promise<boolean> => {
    setErrorMessage(null);
    try {
      await dependencies.registrarSegmento.execute(input);
      await loadDetalhe();
      return true;
    } catch (error) {
      dependencies.logger.error('sessao_ativa.registrar_segmento_failed', error);
      setErrorMessage(translate(locale, 'sessao.errors.registrarSegmento'));
      return false;
    }
  };

  const onRemoverSegmento = async (segmentoId: string) => {
    setErrorMessage(null);
    try {
      await dependencies.removerSegmento.execute(segmentoId);
      await loadDetalhe();
    } catch (error) {
      dependencies.logger.error('sessao_ativa.remover_segmento_failed', error);
      setErrorMessage(translate(locale, 'sessao.errors.removerSegmento'));
    }
  };

  const onAtualizarMetodo = async (sessaoExercicioId: string, metodo: SessaoExercicioPrimitives['metodo']) => {
    setErrorMessage(null);
    try {
      await dependencies.atualizarMetodoSessaoExercicio(sessaoExercicioId, metodo);
      await loadDetalhe();
    } catch (error) {
      dependencies.logger.error('sessao_ativa.atualizar_metodo_failed', error);
      setErrorMessage(translate(locale, 'sessao.errors.atualizarTecnica'));
    }
  };

  const onUpdateSerie = async (input: UpdateSerieInput) => {
    setErrorMessage(null);
    try {
      await dependencies.updateSerie.execute(input);
      setDetalhe((prev) =>
        prev === null
          ? prev
          : {
              ...prev,
              exercicios: prev.exercicios.map((ex) =>
                ex.series.some((s) => s.id === input.serieId)
                  ? {
                      ...ex,
                      series: ex.series.map((s) =>
                        s.id === input.serieId
                          ? {
                              ...s,
                              cargaKg: input.cargaKg,
                              repeticoes: input.repeticoes,
                              observacao: input.observacao !== undefined ? input.observacao : s.observacao,
                            }
                          : s,
                      ),
                    }
                  : ex,
              ),
            },
      );
    } catch (error) {
      dependencies.logger.error('sessao_ativa.update_serie_failed', error);
      if (error instanceof SessaoValidationError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage(translate(locale, 'sessao.errors.atualizarSerie'));
      }
    }
  };

  return {
    detalhe,
    sugestoes,
    availableExercises,
    exerciciosCarregando,
    showAddExercise,
    errorMessage,
    feedbackMessage,
    isFinalizing,
    isCanceling,
    temSerieValida,
    candidatosSubstituicao,
    sessaoExercicioSubstituindo,
    onRegistrarSerie,
    onRegistrarSeriesEmLote,
    onRegistrarSegmento,
    onRemoverSegmento,
    onDeleteSerie,
    onDeleteSeries,
    exclusoesPendentes: exclusoes.pendentes,
    onDesfazerExclusao: exclusoes.desfazer,
    onUpdateSerie,
    onToggleRealizado,
    onToggleRealizadoGrupo,
    onAddExercicio,
    onToggleShowAddExercise: () => {
      if (!showAddExercise) ensureExercisesLoaded();
      setShowAddExercise((v) => !v);
    },
    onFinalizar,
    onCancelar,
    onAbrirSubstituicao,
    onConfirmarSubstituicao,
    onFecharSubstituicao,
    onAtualizarMetodo,
  };
}
