import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { ListExercisesUseCase } from '../../../application/exercises/use-cases/ListExercisesUseCase';
import { ExercicioJaNaSessaoError } from '../../../application/sessoes/errors/ExercicioJaNaSessaoError';
import { SessaoEncerradaError } from '../../../application/sessoes/errors/SessaoEncerradaError';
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
import { EsperaDaTransacaoEsgotadaError } from '../../../domain/shared/errors/EsperaDaTransacaoEsgotadaError';
import type { AppLogger } from '../../../infrastructure/logging/AppLogger';
import { generateId } from '../../../shared/utils/generateId';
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

/** `erro`: a série não foi gravada, com a mensagem para mostrar. */
export type ResultadoDaSerie = true | { erro: string };

export interface SessaoAtivaControllerState {
  detalhe: SessaoDetalhe | null;
  sugestoes: Record<string, SugestaoProgressao | null>;
  availableExercises: ExercisePrimitives[];
  /** Catálogo do sheet "adicionar exercício" ainda sendo lido. */
  exerciciosCarregando?: boolean;
  showAddExercise: boolean;
  errorMessage: string | null;
  /** Muda a cada erro, mesmo com texto igual: fechar o aviso de um não esconde o próximo. */
  erroId?: number;
  /** O erro é de registrar série, que a tela do exercício já mostra. */
  erroNoFormulario?: boolean;
  feedbackMessage: string | null;
  isFinalizing: boolean;
  isCanceling: boolean;
  temSerieValida: boolean;
  candidatosSubstituicao: CandidatoSubstituto[];
  sessaoExercicioSubstituindo: string | null;
  onRegistrarSerie: (input: RegistrarSerieInput) => Promise<ResultadoDaSerie | void>;
  /** `false` se alguma série falhou; as gravadas antes dela já estão em `detalhe`. */
  onRegistrarSeriesEmLote: (inputs: RegistrarSerieInput[]) => Promise<boolean | void>;
  /** `true` em sucesso — os chamadores (form inline de degrau) só fecham/limpam quando `true`. */
  onRegistrarSegmento: (input: RegistrarSegmentoInput) => Promise<boolean>;
  onRemoverSegmento: (segmentoId: string) => Promise<void>;
  onDeleteSerie: (serieId: string) => Promise<void>;
  onDeleteSeries: (serieIds: string[]) => Promise<void>;
  exclusoesPendentes?: ExclusaoPendente[];
  onDesfazerExclusao?: (id: string) => Promise<void>;
  /** `false` se não gravou. */
  onUpdateSerie: (input: UpdateSerieInput) => Promise<boolean | void>;
  /** `false` se não gravou. */
  onToggleRealizado: (sessaoExercicioId: string) => Promise<boolean | void>;
  onToggleRealizadoGrupo: (sessaoExercicioIds: string[]) => Promise<boolean | void>;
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
  const [erro, setErro] = useState<{ id: number; texto: string | null; noFormulario: boolean }>({ id: 0, texto: null, noFormulario: false });
  /** `noFormulario`: a tela do exercício já mostra este erro junto ao botão de registrar. */
  const setErrorMessage = (texto: string | null, noFormulario = false) => setErro((antes) => ({ id: antes.id + 1, texto, noFormulario }));
  /** Se a vez no banco não chegou, a mensagem diz que nada foi gravado; senão, é a de `chave`. */
  const textoDaFalha = (error: unknown, chave: string) =>
    translate(locale, error instanceof EsperaDaTransacaoEsgotadaError ? 'sessao.errors.esperaEsgotada' : chave);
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

  /** Por exercício, o id da série cuja gravação falhou: tentar de novo usa o mesmo, e nunca cria uma segunda linha. */
  const idsPendentesRef = useRef(new Map<string, string>());

  const loadDetalhe = useCallback(async () => {
    try {
      const d = await dependencies.getSessaoDetalhe.execute(sessao.id);
      setDetalhe(d);
      // Uma tentativa dada como falha que aparece aqui entrou: a próxima série é outra.
      const gravadas = new Set(d.exercicios.flatMap((ex) => ex.series.map((s) => s.id)));
      for (const [exercicio, id] of idsPendentesRef.current) if (gravadas.has(id)) idsPendentesRef.current.delete(exercicio);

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

  type SerieNova = Awaited<ReturnType<RegistrarSerieUseCase['execute']>>;

  /** A série `id`, se ela está no banco com os valores pedidos. */
  const lerSerieGravada = async (id: string, input: RegistrarSerieInput): Promise<SerieNova | null> => {
    try {
      const d = await dependencies.getSessaoDetalhe.execute(sessao.id);
      const serie = d.exercicios.flatMap((ex) => ex.series).find((s) => s.id === id);
      // Com outros valores, o que está lá é a tentativa anterior: a correção da pessoa não entrou.
      const campos = ['cargaKg', 'repeticoes', 'duracaoSegundos', 'distanciaMetros', 'intensidade', 'observacao'] as const;
      const gravado = (valor?: string | number | null) => (typeof valor === 'string' ? valor.trim() : valor) || null;
      const degraus = (lista: { cargaKg?: number | null; repeticoes?: number | null }[] = []) => lista.map((x) => `${x.cargaKg}x${x.repeticoes}`).join();
      const igual = serie && campos.every((campo) => gravado(serie[campo]) === gravado(input[campo])) && degraus(serie.segmentos) === degraus(input.segmentos);
      return igual ? serie : null;
    } catch {
      return null;
    }
  };

  /** Grava uma série. Se o banco acusa erro mas ela está lá, é sucesso: dizer que falhou faria a pessoa repetir. */
  const registrarUma = async (input: RegistrarSerieInput): Promise<SerieNova> => {
    const pendentes = idsPendentesRef.current;
    const id = pendentes.get(input.sessaoExercicioId) ?? generateId('serie');
    pendentes.set(input.sessaoExercicioId, id);
    let nova: SerieNova;
    try {
      nova = await dependencies.registrarSerie.execute({ ...input, id });
    } catch (error) {
      const gravada = error instanceof SessaoValidationError ? null : await lerSerieGravada(id, input);
      if (!gravada) throw error;
      dependencies.logger.error('sessao_ativa.serie_gravada_com_erro', error);
      nova = gravada;
    }
    pendentes.delete(input.sessaoExercicioId);
    return nova;
  };

  /** Acrescenta as séries gravadas; a que já estava na tela (pedido repetido) é trocada, não repetida. */
  const comNovas = (series: SessaoDetalhe['exercicios'][number]['series'], novas: SerieNova[]) =>
    [...series.filter((s) => !novas.some((nova) => nova?.id === s.id)), ...novas];

  const onRegistrarSerie = async (input: RegistrarSerieInput): Promise<ResultadoDaSerie> => {
    setErrorMessage(null);
    try {
      const nova = await registrarUma(input);
      const alvo = detalhe?.exercicios.find((ex) => ex.sessaoExercicio.id === input.sessaoExercicioId);
      const carga = alvo ? novaCargaPadrao(alvo.sessaoExercicio, input) : null;
      patchExercicios(new Set([input.sessaoExercicioId]), (ex) => ({
        ...ex,
        series: comNovas(ex.series, [nova]),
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
      const texto = error instanceof SessaoValidationError ? error.message : textoDaFalha(error, 'sessao.errors.registrarSerie');
      setErrorMessage(texto, true);
      return { erro: texto };
    }
  };

  const onRegistrarSeriesEmLote = async (pedidas: RegistrarSerieInput[]): Promise<boolean> => {
    setErrorMessage(null);
    // Uma de cada vez: a ordem de cada série sai da maior já gravada, e as cargas do lote podem ser diferentes.
    const novas: SerieNova[] = [];
    try {
      for (const input of pedidas) novas.push(await registrarUma(input));
    } catch (error) {
      dependencies.logger.error('sessao_ativa.registrar_series_lote_failed', error);
      // O formulário diz que o lote falhou; se nem a primeira série entrou por falta de vez, o aviso diz isso também.
      const semVez = error instanceof EsperaDaTransacaoEsgotadaError && novas.length === 0;
      setErrorMessage(translate(locale, semVez ? 'sessao.errors.esperaEsgotada' : 'sessao.errors.registrarSeries'), !semVez);
    }
    // Com falha no meio, as que entraram no banco aparecem na tela: tentar de novo grava só o resto.
    if (novas.length > 0) await mostrarSeriesDoLote(pedidas.slice(0, novas.length), novas);
    return novas.length === pedidas.length;
  };

  const mostrarSeriesDoLote = async (inputs: RegistrarSerieInput[], novas: SerieNova[]) => {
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
      series: comNovas(ex.series, porExercicio.get(ex.sessaoExercicio.id) ?? []),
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

  /** Mostra o erro se algum pedido falhou. Devolve `true` se todos deram certo. */
  const avisarFalhas = (resultados: PromiseSettledResult<unknown>[], evento: string, chave: string): boolean => {
    const falhas = resultados.filter((resultado) => resultado.status === 'rejected');
    if (falhas.length === 0) return true;
    falhas.forEach(({ reason }) => dependencies.logger.error(`sessao_ativa.${evento}`, reason));
    // "Nada foi gravado" só vale se nenhum entrou.
    setErrorMessage(falhas.length === resultados.length ? textoDaFalha(falhas[0].reason, chave) : translate(locale, chave));
    return false;
  };

  const onDeleteSerie = async (serieId: string) => {
    setErrorMessage(null);
    const retrato = retratoDasSeries([serieId]);
    try {
      await dependencies.deleteSerie.execute(serieId);
      removerSeriesDoEstado(new Set([serieId]));
      exclusoes.registrar(retrato);
    } catch (error) {
      dependencies.logger.error('sessao_ativa.delete_serie_failed', error);
      setErrorMessage(textoDaFalha(error, 'sessao.errors.removerSerie'));
    }
  };

  const onDeleteSeries = async (serieIds: string[]) => {
    setErrorMessage(null);
    const retrato = retratoDasSeries(serieIds);
    // Cada série é uma transação: se só uma falhar, as outras saíram do banco e têm de sair da tela.
    const resultados = await Promise.allSettled(serieIds.map((id) => dependencies.deleteSerie.execute(id)));
    const apagadas = new Set(serieIds.filter((_, i) => resultados[i].status === 'fulfilled'));
    removerSeriesDoEstado(apagadas);
    exclusoes.registrar(retrato.filter((serie) => apagadas.has(serie.id)));
    avisarFalhas(resultados, 'delete_series_failed', 'sessao.errors.removerSeries');
  };

  const onToggleRealizado = async (sessaoExercicioId: string): Promise<boolean> => {
    setErrorMessage(null);
    try {
      await dependencies.toggleExercicioRealizado.execute(sessaoExercicioId);
      patchExercicios(new Set([sessaoExercicioId]), (ex) => ({
        ...ex,
        sessaoExercicio: { ...ex.sessaoExercicio, realizado: !ex.sessaoExercicio.realizado },
      }));
      return true;
    } catch (error) {
      dependencies.logger.error('sessao_ativa.toggle_realizado_failed', error);
      setErrorMessage(textoDaFalha(error, 'sessao.errors.atualizarExercicio'));
      return false;
    }
  };

  const onToggleRealizadoGrupo = async (sessaoExercicioIds: string[]): Promise<boolean> => {
    setErrorMessage(null);
    const resultados = await Promise.allSettled(sessaoExercicioIds.map((id) => dependencies.toggleExercicioRealizado.execute(id)));
    // Só os que mudaram no banco: repetir o pedido com os outros desmarcaria o que já foi marcado.
    patchExercicios(new Set(sessaoExercicioIds.filter((_, i) => resultados[i].status === 'fulfilled')), (ex) => ({
      ...ex,
      sessaoExercicio: { ...ex.sessaoExercicio, realizado: !ex.sessaoExercicio.realizado },
    }));
    return avisarFalhas(resultados, 'toggle_realizado_grupo_failed', 'sessao.errors.atualizarExercicios');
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
        setErrorMessage(textoDaFalha(error, 'sessao.errors.adicionarExercicio'));
      }
    }
  };

  /** O que está na tela agora: `onFinalizar` pode ter sido capturado antes da última série gravada. */
  const detalheRef = useRef(detalhe);
  detalheRef.current = detalhe;

  /** A sessão já está finalizada no banco: se a releitura falhar, segue com o que está na tela. */
  const lerDetalheFinalizado = async (finalizada: SessaoTreinoPrimitives | null): Promise<SessaoDetalhe> => {
    try {
      return await dependencies.getSessaoDetalhe.execute(sessao.id);
    } catch (error) {
      const naTela = detalheRef.current;
      if (!naTela) throw error;
      dependencies.logger.error('sessao_ativa.reler_finalizada_failed', error);
      return { ...naTela, sessao: finalizada ?? { ...naTela.sessao, status: 'finalizada' } };
    }
  };

  const onFinalizar = async () => {
    setIsFinalizing(true);
    setErrorMessage(null);
    try {
      let finalizada: SessaoTreinoPrimitives | null = null;
      try {
        finalizada = await dependencies.finalizarSessao.execute(sessao.id);
      } catch (error) {
        if (!(error instanceof SessaoEncerradaError)) throw error;
        dependencies.logger.error('sessao_ativa.finalizar_ja_encerrada', error);
        // "Encerrada" vale para finalizada E cancelada (por exemplo em outro aparelho): só o banco
        // diz qual. Sem conseguir reler, não se afirma que finalizou — a leitura que falha sobe.
        const atual = await dependencies.getSessaoDetalhe.execute(sessao.id);
        if (atual.sessao.status !== 'finalizada') {
          setIsFinalizing(false);
          onCancelado();
          return;
        }
      }

      // A decisao (D6) e uma etapa opcional apos a sessao ja finalizada: uma falha
      // aqui nao pode prender o aluno numa sessao encerrada — cai em 'nenhuma' e loga.
      let decisao: DecisaoFinalizacao = { tipo: 'nenhuma' };
      try {
        decisao = await dependencies.getDecisaoFinalizacao.execute(sessao.id);
      } catch (decisaoError) {
        dependencies.logger.error('sessao_ativa.get_decisao_failed', decisaoError);
      }

      onFinalizado(await lerDetalheFinalizado(finalizada), decisao);
    } catch (error) {
      dependencies.logger.error('sessao_ativa.finalizar_failed', error);
      setErrorMessage(textoDaFalha(error, 'sessao.errors.finalizar'));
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
      setErrorMessage(textoDaFalha(error, 'sessao.errors.cancelar'));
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
      setErrorMessage(textoDaFalha(error, 'sessao.errors.substituir'));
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
      setErrorMessage(textoDaFalha(error, 'sessao.errors.registrarSegmento'));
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
      setErrorMessage(textoDaFalha(error, 'sessao.errors.removerSegmento'));
    }
  };

  const onAtualizarMetodo = async (sessaoExercicioId: string, metodo: SessaoExercicioPrimitives['metodo']) => {
    setErrorMessage(null);
    try {
      await dependencies.atualizarMetodoSessaoExercicio(sessaoExercicioId, metodo);
      await loadDetalhe();
    } catch (error) {
      dependencies.logger.error('sessao_ativa.atualizar_metodo_failed', error);
      setErrorMessage(textoDaFalha(error, 'sessao.errors.atualizarTecnica'));
    }
  };

  const onUpdateSerie = async (input: UpdateSerieInput): Promise<boolean> => {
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
      return true;
    } catch (error) {
      dependencies.logger.error('sessao_ativa.update_serie_failed', error);
      if (error instanceof SessaoValidationError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage(textoDaFalha(error, 'sessao.errors.atualizarSerie'));
      }
      return false;
    }
  };

  return {
    detalhe,
    sugestoes,
    availableExercises,
    exerciciosCarregando,
    showAddExercise,
    errorMessage: erro.texto,
    erroId: erro.id,
    erroNoFormulario: erro.noFormulario,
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
