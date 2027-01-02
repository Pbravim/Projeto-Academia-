import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type { RegistrarSegmentoInput } from '../../../application/sessoes/use-cases/RegistrarSegmentoUseCase';
import type { RegistrarSerieInput } from '../../../application/sessoes/use-cases/RegistrarSerieUseCase';
import type { SugestaoProgressao } from '../../../application/sessoes/use-cases/SugerirProgressaoUseCase';
import type { SerieComSegmentos } from '../../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import { ehCargaOpcional } from '../../../domain/exercises/cargaOpcional';
import { melhorSerieDaSessaoId } from '../../../domain/progressao/melhorSerie';
import { cargaDeReferencia, cargasOpcionaisQueFaltam, proximaCargaOpcional, repsDeReferencia } from '../../../domain/progressao/sessoesAnteriores';
import type { SessaoExercicioPrimitives } from '../../../domain/sessoes/entities/SessaoExercicio';

type MetodoSessao = SessaoExercicioPrimitives['metodo'];

import { PickerCarousel } from '../components/PickerCarousel';
import { RestTimerBanner } from '../components/RestTimerBanner';
import { MetodoSelector } from '../components/MetodoSelector';
import { DegrauForm } from '../components/DegrauForm';
import { ExercicioHeader } from '../components/ExercicioHeader';
import { SeriesRegistradasList } from '../components/SeriesRegistradasList';
import { SessaoProgressaoContext } from '../components/SessaoProgressaoContext';
import { UltimaSessaoCard } from '../components/UltimaSessaoCard';
import { AlvoDaFicha } from '../components/AlvoDaFicha';
import { MetaDaSemana } from '../components/MetaDaSemana';
import { SugestaoDoBloco } from '../components/SugestaoDoBloco';
import { CampoCargaOpcional } from '../components/CampoCargaOpcional';
import { useConfirmacaoUnica } from '../hooks/useConfirmacaoUnica';
import { useDegrauForm } from '../hooks/useDegrauForm';
import { type GravacoesEmCurso, type ResultadoGravacao, useGravacaoUnica } from '../hooks/useGravacaoUnica';
import type { ResultadoDaSerie } from '../hooks/useSessaoAtivaController';
import { formatFaixa } from '../../treinos/presenters/faixaReps';
import { textoDaSerieComCargaOpcional } from '../presenters/buildUltimaSessaoViewModel';
import { precisaDegrauPrescrito, mostraDescanso, formatSerieMetric } from '../presenters/segmentosPresentation';
import { formatDuracao } from '../../shared/degrauFormatters';
import { exerciseNameLabel } from '../../exercises/exerciseNameLabel';
import { ExerciseMediaViewer } from '../../exercises/components/ExerciseMediaViewer';
import { ConfirmDialog } from '../../shared/components/ConfirmDialog';
import { useAndroidBack } from '../../shared/hooks/useAndroidBack';
import { parseDecimalInput } from '../../../shared/utils/parseDecimalInput';
import { useTheme } from '../../shared/theme';
import { useFecharComVoltar, useVoltarDaSubtela } from '../../shared/voltar';
import { useLocale, useT } from '../../shared/i18n';
import { formatNumber } from '../../shared/i18n/formatters';
import { cargaEstaNoSeletor, KG_VALUES, kgToIndex } from '../cargaValues';
import { aceitaCargaOpcional, cargaParaCampo, lerCargaOpcional, semZeroAEsquerda, valoresIniciais } from '../valoresDoFormulario';

interface Props {
  sessaoExercicio: SessaoExercicioPrimitives;
  series: SerieComSegmentos[];
  sugestao: SugestaoProgressao | null;
  isLastExercicio: boolean;
  canFinalizar?: boolean;
  mediaOnline: string | null;
  mediaLocal: string | null;
  onRegistrarSerie: (input: RegistrarSerieInput) => Promise<ResultadoDaSerie | void>;
  onRegistrarSeriesEmLote: (inputs: RegistrarSerieInput[]) => Promise<boolean | void>;
  onDeleteSerie: (id: string) => Promise<void>;
  onUpdateSerie: (input: { serieId: string; cargaKg: number; repeticoes: number; observacao?: string | null }) => Promise<boolean | void>;
  /** `false`: não gravou. */
  onToggleRealizado: (id: string) => Promise<boolean | void>;
  onAbrirSubstituicao: (id: string) => Promise<void>;
  onAtualizarMetodo: (id: string, metodo: MetodoSessao) => Promise<void>;
  onRegistrarSegmento: (input: RegistrarSegmentoInput) => Promise<boolean>;
  onRemoverSegmento: (id: string) => Promise<void>;
  onProximoExercicio: () => void;
  /** A espera dela aparece no botão. */
  onFinalizarSessao: () => void | Promise<void>;
  onBack: () => void;
  /** Descanso escolhido antes neste exercício, nesta sessão; `undefined` = ainda não escolheu. */
  descansoEscolhido?: number | null;
  onEscolherDescanso?: (sessaoExercicioId: string, segundos: number | null) => void;
  /** A sessão veio de uma ficha do personal: a carga opcional não é enviada a ele. */
  sessaoDeFicha?: boolean;
  /** Gravações em curso da sessão: reabrir o exercício durante uma delas não deixa gravar de novo. */
  gravacoes?: GravacoesEmCurso;
}

interface TimerState { total: number; runId: number }

// 0, 2.5, 5, …, 200 kg

const DESCANSO_PRESETS: { label: string; value: number | null }[] = [
  { label: '', value: null },
  { label: '30s', value: 30 },
  { label: '45s', value: 45 },
  { label: '1min', value: 60 },
  { label: '90s', value: 90 },
  { label: '2min', value: 120 },
  { label: '3min', value: 180 },
];

function kgIndexFor(kg: number): number {
  return kgToIndex(kg);
}

export function ExercicioDetalheScreen({
  sessaoExercicio,
  series,
  sugestao,
  isLastExercicio,
  canFinalizar = true,
  mediaOnline,
  mediaLocal,
  onRegistrarSerie,
  onRegistrarSeriesEmLote,
  onDeleteSerie,
  onUpdateSerie,
  onToggleRealizado,
  onAbrirSubstituicao,
  onAtualizarMetodo,
  onRegistrarSegmento,
  onRemoverSegmento,
  onProximoExercicio,
  onFinalizarSessao,
  onBack,
  descansoEscolhido,
  onEscolherDescanso,
  sessaoDeFicha = false,
  gravacoes,
}: Props) {
  const c = useTheme();
  const locale = useLocale();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  useAndroidBack(useVoltarDaSubtela(onBack));
  const degrau2 = useDegrauForm(locale, { cargaVaziaEhConvite: true });

  const trackingType = sessaoExercicio.trackingTypeSnapshot;
  const cargaEhOpcional = aceitaCargaOpcional(sessaoExercicio);

  // --- form state ---
  const [mediaVisible, setMediaVisible] = useState(false);

  const inicio = valoresIniciais(sessaoExercicio, series);
  const descansoInicial = descansoEscolhido !== undefined ? descansoEscolhido : sessaoExercicio.tempoDescansoSegundos ?? null;
  // Carga/reps já feitas que o seletor não tem abrem digitadas, com o valor exato.
  const cargaModeInicial = inicio.daUltimaSerie && inicio.cargaKg != null && !cargaEstaNoSeletor(inicio.cargaKg) ? 'text' : 'carousel';
  const repsModeInicial = inicio.daUltimaSerie && (inicio.repeticoes ?? 0) > 30 ? 'text' : 'carousel';
  // O teclado só sobe quando a pessoa pede para digitar, não ao abrir a tela.
  const [pediuDigitar, setPediuDigitar] = useState(false);

  const [cargaMode, setCargaMode] = useState<'carousel' | 'text'>(cargaModeInicial);
  const [cargaIndex, setCargaIndex] = useState(inicio.cargaKg != null ? kgIndexFor(inicio.cargaKg) : 0);
  const historicoDoExercicio = useContext(SessaoProgressaoContext)?.get(sessaoExercicio.id);
  const cargasDeHoje = series.filter((s) => s.tipoSerie === 'valida').map((s) => s.cargaKg || null);
  const cargaProposta = cargaEhOpcional
    ? proximaCargaOpcional(cargasDeHoje, historicoDoExercicio ?? [], sessaoExercicio.cargaPadrao) : null;
  const cargaTextInicial = cargaEhOpcional ? cargaParaCampo(cargaProposta, locale) : String(inicio.cargaKg ?? '');
  const [cargaText, setCargaText] = useState(cargaTextInicial);
  const [cargaErro, setCargaErro] = useState<string | null>(null);
  const campoCargaRef = useRef<TextInput>(null);
  /**
   * Carga opcional digitada e ainda não gravada; `enviadaCom` é quantas séries havia ao mandar gravar.
   * Só a série gravada a consome: apagar, desfazer ou editar outra série não mexe no que foi digitado.
   */
  const cargaDigitadaRef = useRef<{ enviadaCom: number | null } | null>(null);
  const marcarCargaEnviada = () => { if (cargaDigitadaRef.current) cargaDigitadaRef.current = { enviadaCom: series.length }; };

  const [repsMode, setRepsMode] = useState<'carousel' | 'text'>(repsModeInicial);
  const [repsIndex, setRepsIndex] = useState(Math.max(0, Math.min((inicio.repeticoes ?? 8) - 1, 29)));
  const [repsText, setRepsText] = useState(String(inicio.repeticoes ?? 8));

  // --- non-strength form state ---
  const [duracaoMinText, setDuracaoMinText] = useState(
    inicio.duracaoSegundos != null ? String(Math.floor(inicio.duracaoSegundos / 60)) : '',
  );
  const [duracaoSecText, setDuracaoSecText] = useState(
    inicio.duracaoSegundos != null ? String(inicio.duracaoSegundos % 60) : '',
  );
  const [intensidadeText, setIntensidadeText] = useState(
    inicio.intensidade != null ? String(inicio.intensidade) : '',
  );
  const [distanciaText, setDistanciaText] = useState(
    inicio.distanciaMetros != null ? String(inicio.distanciaMetros) : '',
  );
  const [holdSecText, setHoldSecText] = useState(
    inicio.duracaoSegundos != null ? String(inicio.duracaoSegundos) : '',
  );
  const [repsOnlyText, setRepsOnlyText] = useState(
    inicio.repeticoes != null ? String(inicio.repeticoes) : '',
  );

  const [descanso, setDescanso] = useState<number | null>(descansoInicial);
  const [metodo, setMetodo] = useState<MetodoSessao>(sessaoExercicio.metodo);
  const [customDescansoOpen, setCustomDescansoOpen] = useState(false);
  const [customDescansoText, setCustomDescansoText] = useState('');
  useFecharComVoltar(customDescansoOpen && !sessaoExercicio.realizado, () => setCustomDescansoOpen(false));

  const [obs, setObs] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const gravacao = useGravacaoUnica(sessaoExercicio.id, gravacoes);
  const isSubmittingSerie = gravacao.gravando;

  const bestSerieId = useMemo(() => (trackingType === 'reps_load' ? melhorSerieDaSessaoId(series) : null), [series, trackingType]);

  // --- timer ---
  // A contagem por segundo vive no RestTimerBanner; aqui só existe o "há um
  // descanso ativo" — o ecrã inteiro não re-renderiza a cada tick.
  const cargaTocadaRef = useRef(false);
  const repsTocadaRef = useRef(false);
  const [timer, setTimer] = useState<TimerState | null>(null);
  const [timerMinimized, setTimerMinimized] = useState(false);
  const timerRunIdRef = useRef(0);

  useEffect(() => {
    cargaTocadaRef.current = inicio.daUltimaSerie;
    repsTocadaRef.current = inicio.daUltimaSerie;
    setPediuDigitar(false);
    setCargaMode(cargaModeInicial);
    setCargaIndex(inicio.cargaKg != null ? kgIndexFor(inicio.cargaKg) : 0);
    cargaDigitadaRef.current = null;
    setCargaText(cargaTextInicial);
    setCargaErro(null);
    setRepsMode(repsModeInicial);
    setRepsIndex(Math.max(0, Math.min((inicio.repeticoes ?? 8) - 1, 29)));
    setRepsText(String(inicio.repeticoes ?? 8));
    setDuracaoMinText(inicio.duracaoSegundos != null ? String(Math.floor(inicio.duracaoSegundos / 60)) : '');
    setDuracaoSecText(inicio.duracaoSegundos != null ? String(inicio.duracaoSegundos % 60) : '');
    setIntensidadeText(inicio.intensidade != null ? String(inicio.intensidade) : '');
    setDistanciaText(inicio.distanciaMetros != null ? String(inicio.distanciaMetros) : '');
    setHoldSecText(inicio.duracaoSegundos != null ? String(inicio.duracaoSegundos) : '');
    setRepsOnlyText(inicio.repeticoes != null ? String(inicio.repeticoes) : '');
    setDescanso(descansoInicial);
    setMetodo(sessaoExercicio.metodo);
    setCustomDescansoOpen(false);
    setCustomDescansoText('');
    setObs('');
    setFormError(null);
    setTimer(null);
    setTimerMinimized(false);
    // Degrau 2 prescrito: prefill quando o template já abre em drop_set/rest_pause
    // (achado #2) e reset ao trocar de exercício, para não vazar texto do anterior.
    if (precisaDegrauPrescrito(sessaoExercicio.metodo)) {
      degrau2.prefillFrom(sessaoExercicio, sessaoExercicio.metodo);
    } else {
      degrau2.reset();
    }
  }, [sessaoExercicio.id]);

  // Sem carga prescrita, o seletor abre na carga da última sessão (a série "a
  // superar"), e não em 0 kg. Depois que a pessoa mexe na carga, não é mais trocada.
  const cargaReferencia = useMemo(
    () => (trackingType === 'reps_load' && sessaoExercicio.cargaPadrao == null && historicoDoExercicio
      ? cargaDeReferencia(historicoDoExercicio, series.length)
      : null),
    [trackingType, sessaoExercicio.cargaPadrao, historicoDoExercicio, series.length],
  );
  useEffect(() => {
    if (cargaReferencia == null || cargaTocadaRef.current) return;
    setCargaIndex(kgIndexFor(cargaReferencia));
    setCargaText(String(cargaReferencia));
  }, [cargaReferencia, sessaoExercicio.id]);
  // Carga opcional: a cada série o campo recebe a carga proposta (ver `proximaCargaOpcional`), menos
  // quando a pessoa já digitou a desta série.
  useEffect(() => {
    const digitada = cargaDigitadaRef.current;
    if (!cargaEhOpcional || (digitada && (digitada.enviadaCom === null || series.length <= digitada.enviadaCom))) return;
    cargaDigitadaRef.current = null;
    setCargaErro(null);
    setCargaText(cargaParaCampo(cargaProposta, locale));
  }, [cargaEhOpcional, cargaProposta, series.length, sessaoExercicio.id, locale]);
  // As repetições seguem a mesma ideia: abrem no que foi feito na última sessão
  // (o número a superar), não na meta do treino, até a pessoa mexer nelas.
  const repsReferencia = useMemo(
    () => (trackingType === 'reps_load' && historicoDoExercicio ? repsDeReferencia(historicoDoExercicio, series.length) : null),
    [trackingType, historicoDoExercicio, series.length],
  );
  useEffect(() => {
    if (repsReferencia == null || repsTocadaRef.current || repsReferencia < 1 || repsReferencia > 30) return;
    setRepsIndex(repsReferencia - 1);
    setRepsText(String(repsReferencia));
  }, [repsReferencia, sessaoExercicio.id]);
  const mudarRepsIndex = useCallback((index: number) => { repsTocadaRef.current = true; setRepsIndex(index); }, []);
  const mudarCargaIndex = useCallback((index: number) => { cargaTocadaRef.current = true; setCargaIndex(index); }, []);
  const mudarCargaText = useCallback((texto: string) => {
    cargaTocadaRef.current = true;
    cargaDigitadaRef.current = { enviadaCom: null };
    setCargaErro(null);
    setCargaText((antes) => semZeroAEsquerda(texto, antes));
  }, []);
  const escolherDescanso = (segundos: number | null) => {
    setDescanso(segundos);
    onEscolherDescanso?.(sessaoExercicio.id, segundos);
  };

  const startTimer = (segundos: number) => {
    setTimerMinimized(true); // começa pequeno: aberto, cobria a carga e as repetições da próxima série
    timerRunIdRef.current += 1;
    setTimer({ total: segundos, runId: timerRunIdRef.current });
  };

  const skipTimer = () => {
    setTimer(null);
  };

  // --- kg mode toggle ---
  const switchToText = () => {
    setPediuDigitar(true);
    setCargaText(String(KG_VALUES[cargaIndex]));
    setCargaMode('text');
  };

  const switchToCarousel = () => {
    const num = parseDecimalInput(cargaText);
    if (Number.isFinite(num) && num >= 0) setCargaIndex(kgIndexFor(num));
    setCargaMode('carousel');
  };

  const switchRepsToText = () => {
    setPediuDigitar(true);
    setRepsText(String(repsIndex + 1));
    setRepsMode('text');
  };

  const switchRepsToCarousel = () => {
    const num = parseInt(repsText, 10);
    if (Number.isInteger(num) && num >= 1 && num <= 30) setRepsIndex(num - 1);
    setRepsMode('carousel');
  };

  // sugestao fills text mode (exact decimal values may not be in carousel steps)
  const handleSugestao = () => {
    setPediuDigitar(true);
    setCargaText(String(sugestao!.cargaSugerida));
    setCargaMode('text');
  };

  const sugestaoLabel = (() => {
    if (!sugestao) return '';
    const ref = sessaoExercicio.cargaPadrao;
    if (ref != null) {
      const delta = sugestao.cargaSugerida - ref;
      return delta !== 0 ? `${delta > 0 ? '+' : ''}${formatNumber(delta, locale)} kg` : `${formatNumber(sugestao.cargaSugerida, locale)} kg`;
    }
    return `${formatNumber(sugestao.cargaSugerida, locale)} kg`;
  })();

  const adjustCarga = (delta: number) => {
    cargaTocadaRef.current = true;
    const current = parseDecimalInput(cargaText);
    const base = Number.isFinite(current) && current >= 0 ? current : 0;
    const result = Math.max(0, Math.round((base + delta) * 10) / 10);
    setCargaText(String(result));
  };

  // --- custom rest ---
  const handleConfirmCustomDescanso = () => {
    const num = parseInt(customDescansoText, 10);
    if (Number.isInteger(num) && num > 0) {
      escolherDescanso(num);
      setCustomDescansoOpen(false);
      setCustomDescansoText('');
    }
  };

  const isCustomDescanso = descanso !== null && !DESCANSO_PRESETS.some(p => p.value === descanso);

  // --- submit ---
  const cargaOpcionalDigitada = () => (cargaEhOpcional ? lerCargaOpcional(cargaText) : undefined);
  /** Carga que não vale: mostra o erro no campo e leva o foco até ele, que pode estar fora da tela. */
  const recusarCargaInvalida = (): boolean => {
    if (!Number.isNaN(cargaOpcionalDigitada())) return false;
    setCargaErro(t('sessao.detalhe.cargaInvalida'));
    campoCargaRef.current?.focus();
    return true;
  };
  /** Grava e só então limpa o formulário e inicia o descanso; na falha, mostra o erro e mantém o que foi digitado. */
  const enviarSerie = async (input: RegistrarSerieInput): Promise<ResultadoGravacao> => {
    const resultado = await onRegistrarSerie(input);
    if (typeof resultado === 'object') {
      if (cargaDigitadaRef.current) cargaDigitadaRef.current = { enviadaCom: null };
      setFormError(resultado.erro);
      return 'falhou';
    }
    if (input.segmentos) degrau2.prefillFrom(sessaoExercicio, metodo);
    if (descanso != null) startTimer(descanso);
    setObs('');
    return 'gravou';
  };
  const registrarSerie = async (): Promise<ResultadoGravacao> => {
    setFormError(null);

    if (trackingType === 'cardio') {
      const min = parseInt(duracaoMinText, 10) || 0;
      const sec = parseInt(duracaoSecText, 10) || 0;
      const totalSegundos = min * 60 + sec;
      if (!Number.isInteger(totalSegundos) || totalSegundos < 1) {
        setFormError(t('sessao.detalhe.duracaoInvalidaCardio'));
        return 'falhou';
      }

      let intensidade: number | undefined;
      if (intensidadeText.trim() !== '') {
        const intNum = parseDecimalInput(intensidadeText);
        if (!Number.isFinite(intNum) || intNum < 0) {
          setFormError(t('sessao.detalhe.intensidadeInvalida'));
          return 'falhou';
        }
        intensidade = intNum;
      }

      let distanciaMetros: number | undefined;
      if (distanciaText.trim() !== '') {
        const distNum = parseDecimalInput(distanciaText);
        if (!Number.isFinite(distNum) || distNum < 0) {
          setFormError(t('sessao.detalhe.distanciaInvalida'));
          return 'falhou';
        }
        distanciaMetros = distNum;
      }

      return enviarSerie({
        sessaoExercicioId: sessaoExercicio.id,
        duracaoSegundos: totalSegundos,
        intensidade,
        distanciaMetros,
        observacao: obs,
      });
    }

    if (trackingType === 'hold') {
      const segundos = parseInt(holdSecText, 10);
      if (!Number.isInteger(segundos) || segundos < 1) {
        setFormError(t('sessao.detalhe.duracaoInvalidaHold'));
        return 'falhou';
      }

      if (recusarCargaInvalida()) return 'falhou';
      marcarCargaEnviada();

      return enviarSerie({
        sessaoExercicioId: sessaoExercicio.id,
        duracaoSegundos: segundos,
        cargaKg: cargaOpcionalDigitada(),
        observacao: obs,
      });
    }

    if (trackingType === 'reps_only') {
      const repsNum = parseInt(repsOnlyText, 10);
      if (!Number.isInteger(repsNum) || repsNum < 1) {
        setFormError(t('sessao.detalhe.repsInvalidas'));
        return 'falhou';
      }

      if (recusarCargaInvalida()) return 'falhou';
      marcarCargaEnviada();

      return enviarSerie({
        sessaoExercicioId: sessaoExercicio.id,
        repeticoes: repsNum,
        cargaKg: cargaOpcionalDigitada(),
        observacao: obs,
      });
    }

    // reps_load (default)
    const cargaNum = cargaMode === 'carousel'
      ? KG_VALUES[cargaIndex]
      : parseDecimalInput(cargaText);

    if (!Number.isFinite(cargaNum) || cargaNum < 0) {
      setFormError(t('sessao.detalhe.cargaInvalida'));
      return 'falhou';
    }

    const repsNum = repsMode === 'carousel'
      ? repsIndex + 1
      : parseInt(repsText, 10);

    if (!Number.isInteger(repsNum) || repsNum < 1) {
      setFormError(t('sessao.detalhe.repsInvalidas'));
      return 'falhou';
    }

    // Degrau 2 preenchido porém inválido bloqueia o registro (vazio = convite, sem bloqueio) — achado #1 (r1).
    const { input: degrau2Input, error: degrau2Error } = precisaDegrauPrescrito(metodo)
      ? degrau2.parse()
      : { input: null, error: null };
    if (degrau2Error) return 'falhou';

    return enviarSerie({
      sessaoExercicioId: sessaoExercicio.id,
      cargaKg: cargaNum,
      repeticoes: repsNum,
      observacao: obs,
      segmentos: degrau2Input ? [degrau2Input] : undefined,
    });
  };
  const handleAdd = () => gravacao.gravar(registrarSerie);

  const formatKgItem = useCallback((i: number) => formatNumber(KG_VALUES[i], locale), [locale]);
  const formatRepsItem = useCallback((i: number) => String(i + 1), []);

  const valoresDoFormularioDeForca = () => {
    const cargaNum = cargaMode === 'carousel' ? KG_VALUES[cargaIndex] : parseDecimalInput(cargaText);
    const repsNum = repsMode === 'carousel' ? repsIndex + 1 : parseInt(repsText, 10);
    return {
      cargaFinal: Number.isFinite(cargaNum) && cargaNum >= 0 ? cargaNum : (sessaoExercicio.cargaPadrao ?? 0),
      repsFinal: Number.isInteger(repsNum) && repsNum >= 1 ? repsNum : (sessaoExercicio.execucoesRecomendadas ?? 1),
    };
  };
  /** Carga opcional: as séries que faltam, uma a uma. A confirmação descreve exatamente esta lista. */
  const seriesOpcionaisQueFaltam = () => {
    const quantas = Math.max(0, (sessaoExercicio.seriesRecomendadas ?? 0) - series.length);
    const digitado = parseInt(trackingType === 'hold' ? holdSecText : repsOnlyText, 10);
    const valido = Number.isInteger(digitado) && digitado >= 1;
    const medida = trackingType === 'hold'
      ? { repeticoes: null, duracaoSegundos: valido ? digitado : (sessaoExercicio.duracaoRecomendadaSegundos ?? 30) }
      : { repeticoes: valido ? digitado : (sessaoExercicio.execucoesRecomendadas ?? 1), duracaoSegundos: null };
    return cargasOpcionaisQueFaltam(quantas, cargaOpcionalDigitada() ?? null, cargasDeHoje, historicoDoExercicio ?? [])
      .map((cargaKg) => ({ ...medida, cargaKg }));
  };
  // O que o "Concluir exercício" vai registrar sozinho, para a confirmação dizer antes de gravar.
  const seriesAPreencher = (() => {
    const count = Math.max(0, (sessaoExercicio.seriesRecomendadas ?? 0) - series.length);
    if (cargaEhOpcional && count > 0) {
      const textos = seriesOpcionaisQueFaltam().map((serie) => textoDaSerieComCargaOpcional(serie, locale, formatNumber));
      return { count, serie: new Set(textos).size === 1 ? textos[0] : textos.join(' | ') };
    }
    if (trackingType !== 'reps_load' || count === 0) return null;
    const { cargaFinal, repsFinal } = valoresDoFormularioDeForca();
    return { count, serie: `${formatNumber(cargaFinal, locale)} kg × ${repsFinal}` };
  })();

  /** As séries que faltam levariam a carga do campo: sem uma que valha, nada é gravado. */
  const cargaImpedeConcluir = () => series.length < (sessaoExercicio.seriesRecomendadas ?? 0) && recusarCargaInvalida();

  // Completa as series que faltam (com os valores atuais do formulario) e marca o exercicio como realizado.
  const concluirExercicio = async (): Promise<ResultadoGravacao> => {
    if (cargaImpedeConcluir()) return 'falhou';
    setFormError(null);
    marcarCargaEnviada();
    let gravou: boolean | void = true;
    const validCount = series.length;
    const recomendadas = sessaoExercicio.seriesRecomendadas ?? 0;
    const missing = Math.max(0, recomendadas - validCount);

    if (missing > 0 && cargaEhOpcional) {
      gravou = await onRegistrarSeriesEmLote(seriesOpcionaisQueFaltam().map(({ repeticoes, duracaoSegundos, cargaKg }) => ({
        sessaoExercicioId: sessaoExercicio.id,
        repeticoes: repeticoes ?? undefined,
        duracaoSegundos: duracaoSegundos ?? undefined,
        cargaKg: cargaKg ?? undefined,
        observacao: '',
      })));
    } else if (missing > 0) {
      let baseInput: RegistrarSerieInput;

      if (trackingType === 'cardio') {
        const min = parseInt(duracaoMinText, 10) || 0;
        const sec = parseInt(duracaoSecText, 10) || 0;
        const totalSegundos = min * 60 + sec;
        const duracaoFinal = Number.isInteger(totalSegundos) && totalSegundos >= 1
          ? totalSegundos
          : (sessaoExercicio.duracaoRecomendadaSegundos ?? 60);
        const intensidadeNum = parseDecimalInput(intensidadeText);
        const distanciaNum = parseDecimalInput(distanciaText);
        baseInput = {
          sessaoExercicioId: sessaoExercicio.id,
          duracaoSegundos: duracaoFinal,
          intensidade: Number.isFinite(intensidadeNum) && intensidadeNum >= 0 ? intensidadeNum : (sessaoExercicio.intensidadeRecomendada ?? undefined),
          distanciaMetros: Number.isFinite(distanciaNum) && distanciaNum >= 0 ? distanciaNum : (sessaoExercicio.distanciaRecomendadaMetros ?? undefined),
          observacao: '',
        };
      } else if (trackingType === 'hold') {
        const segundos = parseInt(holdSecText, 10);
        const duracaoFinal = Number.isInteger(segundos) && segundos >= 1
          ? segundos
          : (sessaoExercicio.duracaoRecomendadaSegundos ?? 30);
        baseInput = {
          sessaoExercicioId: sessaoExercicio.id,
          duracaoSegundos: duracaoFinal,
          observacao: '',
        };
      } else if (trackingType === 'reps_only') {
        const repsNum = parseInt(repsOnlyText, 10);
        const repsFinal = Number.isInteger(repsNum) && repsNum >= 1 ? repsNum : (sessaoExercicio.execucoesRecomendadas ?? 1);
        baseInput = {
          sessaoExercicioId: sessaoExercicio.id,
          repeticoes: repsFinal,
          observacao: '',
        };
      } else {
        const { cargaFinal, repsFinal } = valoresDoFormularioDeForca();
        baseInput = {
          sessaoExercicioId: sessaoExercicio.id,
          cargaKg: cargaFinal,
          repeticoes: repsFinal,
          observacao: '',
        };
      }

      const inputs = Array.from({ length: missing }, () => ({ ...baseInput }));
      gravou = await onRegistrarSeriesEmLote(inputs);
    }
    if (gravou === false) {
      setFormError(t('sessao.errors.registrarSeries'));
      return 'falhou';
    }
    return marcarComoFeito();
  };
  const marcarComoFeito = async (): Promise<ResultadoGravacao> =>
    ((await onToggleRealizado(sessaoExercicio.id)) === false ? 'falhou' : 'concluiu');
  const confirmacaoConcluir = useConfirmacaoUnica(async () => { await gravacao.gravar(concluirExercicio); });

  /**
   * Sai para o próximo exercício ou finaliza. Com uma gravação em curso, espera o resultado: se ela falhar, a pessoa
   * continua aqui, com o erro no exercício certo; se ela já marcou o exercício como feito, não desmarca.
   */
  const seguirAdiante = gravacao.aoTerminar(async (resultado) => {
    if (resultado === 'falhou') return;
    if (!sessaoExercicio.realizado && resultado !== 'concluiu') {
      // Não marcou, ou a pessoa voltou enquanto marcava: não segue adiante.
      if ((await gravacao.gravar(marcarComoFeito)) !== 'concluiu' || !gravacao.naTela()) return;
    }
    if (isLastExercicio) await onFinalizarSessao();
    else onProximoExercicio();
  });

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      onScrollBeginDrag={() => {
        if (timer) setTimerMinimized(true);
      }}
    >
      <ExercicioHeader
        sessaoExercicio={sessaoExercicio}
        onBack={onBack}
        onAbrirSubstituicao={onAbrirSubstituicao}
      />

      {/* Media — only shown while exercise is active */}
      {!sessaoExercicio.realizado ? (
        <ExerciseMediaViewer
          visible={mediaVisible}
          exercicioNome={sessaoExercicio.nomeSnapshot}
          mediaOnline={mediaOnline}
          mediaLocal={mediaLocal}
          onClose={() => setMediaVisible(false)}
        />
      ) : null}

      {/* Stats — shown when exercise is done and has series */}
      {sessaoExercicio.realizado && series.length > 0 ? (() => {
        const validSeries = series;

        const hasMeta = sessaoExercicio.seriesRecomendadas != null
          || sessaoExercicio.execucoesRecomendadas != null
          || sessaoExercicio.cargaPadrao != null
          || sessaoExercicio.duracaoRecomendadaSegundos != null
          || sessaoExercicio.distanciaRecomendadaMetros != null
          || sessaoExercicio.intensidadeRecomendada != null;

        const objetivoBlock = hasMeta ? (
          <>
            <Text style={styles.statsSectionLabel}>{t('sessao.detalhe.objetivo')}</Text>
            <View style={styles.statsPillsMuted}>
              {sessaoExercicio.seriesRecomendadas != null ? (
                <View style={styles.statPill}>
                  <Text style={styles.statValueMuted}>{sessaoExercicio.seriesRecomendadas}</Text>
                  <Text style={styles.statLabel}>{t('sessao.detalhe.seriesLabel')}</Text>
                </View>
              ) : null}
              {sessaoExercicio.execucoesRecomendadas != null ? (
                <View style={styles.statPill}>
                  <Text style={styles.statValueMuted}>{formatFaixa(sessaoExercicio.execucoesRecomendadas, sessaoExercicio.execucoesMaximas)}</Text>
                  <Text style={styles.statLabel}>{t('sessao.detalhe.repsPorSerie')}</Text>
                </View>
              ) : null}
              {sessaoExercicio.cargaPadrao != null ? (
                <View style={styles.statPill}>
                  <Text style={styles.statValueMuted}>{formatNumber(sessaoExercicio.cargaPadrao, locale)} kg</Text>
                  <Text style={styles.statLabel}>{t('sessao.detalhe.cargaLabel')}</Text>
                </View>
              ) : null}
              {sessaoExercicio.duracaoRecomendadaSegundos != null ? (
                <View style={styles.statPill}>
                  <Text style={styles.statValueMuted}>{formatDuracao(sessaoExercicio.duracaoRecomendadaSegundos)}</Text>
                  <Text style={styles.statLabel}>{t('sessao.detalhe.duracaoLabel')}</Text>
                </View>
              ) : null}
              {sessaoExercicio.intensidadeRecomendada != null ? (
                <View style={styles.statPill}>
                  <Text style={styles.statValueMuted}>{sessaoExercicio.intensidadeRecomendada}</Text>
                  <Text style={styles.statLabel}>{t('sessao.detalhe.intensidadeLabel')}</Text>
                </View>
              ) : null}
              {sessaoExercicio.distanciaRecomendadaMetros != null ? (
                <View style={styles.statPill}>
                  <Text style={styles.statValueMuted}>{sessaoExercicio.distanciaRecomendadaMetros}m</Text>
                  <Text style={styles.statLabel}>{t('sessao.detalhe.distanciaLabel')}</Text>
                </View>
              ) : null}
            </View>
            <View style={styles.statsSeparator} />
          </>
        ) : null;

        if (trackingType !== 'reps_load') {
          // Non-strength: no volume/oRM stats, just series count + per-series metric.
          return (
            <View style={styles.statsCard}>
              {objetivoBlock}

              <Text style={styles.statsSectionLabel}>{t('sessao.detalhe.realizado')}</Text>
              <View style={styles.statsPills}>
                <View style={styles.statPill}>
                  <Text style={styles.statValue}>{validSeries.length}</Text>
                  <Text style={styles.statLabel}>{t('sessao.detalhe.seriesLabel')}</Text>
                </View>
              </View>

              <View style={styles.statsSeparator} />
              <Text style={styles.statsSectionLabel}>{t('sessao.detalhe.seriesLabel')}</Text>
              <View style={styles.barLabelRow}>
                {validSeries.map((serie, i) => (
                  <View key={serie.id} style={styles.barLabelCol}>
                    <Text style={styles.chartBarBotLabel}>{formatSerieMetric(serie, trackingType, locale)}</Text>
                    <Text style={styles.chartBarXLabel}>S{i + 1}</Text>
                  </View>
                ))}
              </View>
            </View>
          );
        }

        const totalVolume = validSeries.reduce((sum, s) => sum + (s.cargaKg ?? 0) * (s.repeticoes ?? 0), 0);
        const maxCarga = Math.max(...validSeries.map(s => s.cargaKg ?? 0));
        const totalReps = validSeries.reduce((sum, s) => sum + (s.repeticoes ?? 0), 0);
        const avgReps = Math.round(totalReps / validSeries.length);
        const volumes = validSeries.map(s => (s.cargaKg ?? 0) * (s.repeticoes ?? 0));
        const maxVolume = Math.max(...volumes, 1);
        const BARS_H = 80;

        return (
          <View style={styles.statsCard}>

            {/* Meta / objetivo */}
            {objetivoBlock}

            {/* Realizado */}
            <Text style={styles.statsSectionLabel}>{t('sessao.detalhe.realizado')}</Text>
            <View style={styles.statsPills}>
              <View style={styles.statPill}>
                <Text style={styles.statValue}>{validSeries.length}</Text>
                <Text style={styles.statLabel}>{t('sessao.detalhe.seriesLabel')}</Text>
              </View>
              <View style={styles.statDivider} />
              <View style={styles.statPill}>
                <Text style={styles.statValue}>{avgReps}</Text>
                <Text style={styles.statLabel}>{t('sessao.detalhe.repsPorSerie')}</Text>
              </View>
              <View style={styles.statDivider} />
              <View style={styles.statPill}>
                <Text style={styles.statValue}>{formatNumber(maxCarga, locale)} kg</Text>
                <Text style={styles.statLabel}>{t('sessao.detalhe.maxLabel')}</Text>
              </View>
              <View style={styles.statDivider} />
              <View style={styles.statPill}>
                <Text style={styles.statValue}>{formatNumber(totalVolume, locale)} kg</Text>
                <Text style={styles.statLabel}>{t('sessao.common.volume')}</Text>
              </View>
            </View>

            <View style={styles.statsSeparator} />

            {/* Volume bar chart */}
            <Text style={styles.statsSectionLabel}>{t('sessao.detalhe.volumePorSerie')}</Text>
            <View style={styles.barsContainer}>
              {validSeries.map((serie) => {
                const vol = (serie.cargaKg ?? 0) * (serie.repeticoes ?? 0);
                const barH = Math.max(12, (vol / maxVolume) * BARS_H);
                return (
                  <View key={serie.id} style={styles.barCol}>
                    <Text style={styles.chartBarTopLabel}>{formatNumber(serie.cargaKg ?? 0, locale)} kg</Text>
                    <View style={[styles.chartBar, { height: barH }]} />
                  </View>
                );
              })}
            </View>
            <View style={styles.barLabelRow}>
              {validSeries.map((serie, i) => (
                <View key={serie.id} style={styles.barLabelCol}>
                  <Text style={styles.chartBarBotLabel}>×{serie.repeticoes}</Text>
                  <Text style={styles.chartBarXLabel}>S{i + 1}</Text>
                </View>
              ))}
            </View>

          </View>
        );
      })() : null}

      {/* Navigation — shown when exercise is done */}
      {sessaoExercicio.realizado ? (
        <View style={styles.formCard}>
          <Pressable
            onPress={seguirAdiante}
            disabled={(isLastExercicio && !canFinalizar) || gravacao.saindo}
            accessibilityState={{ busy: gravacao.saindo, disabled: (isLastExercicio && !canFinalizar) || gravacao.saindo }}
            style={({ pressed }) => [
              styles.navegacaoBtn,
              isLastExercicio ? styles.navegacaoBtnFinalizar : styles.navegacaoBtnProximo,
              pressed ? { opacity: 0.85 } : null,
              ((isLastExercicio && !canFinalizar) || gravacao.saindo) ? { opacity: 0.4 } : null,
            ]}
          >
            <Text style={[styles.navegacaoBtnText, isLastExercicio ? styles.navegacaoBtnTextFinalizar : styles.navegacaoBtnTextProximo]}>
              {gravacao.saindo ? t('sessao.common.salvandoAguarde') : isLastExercicio ? t('sessao.common.finalizarSessao') : t('sessao.common.proximoExercicio')}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => { void gravacao.gravar(marcarComoFeito); }}
            disabled={isSubmittingSerie}
            style={({ pressed }) => [styles.navegacaoBtn, styles.retomarBtn, pressed ? { opacity: 0.7 } : null, isSubmittingSerie ? { opacity: 0.4 } : null]}
          >
            <Text style={[styles.navegacaoBtnText, styles.retomarBtnText]}>{t('sessao.common.retomarExercicio')}</Text>
          </Pressable>
        </View>
      ) : null}

      {trackingType === 'reps_load' ? (
        <AlvoDaFicha
          repeticoes={sessaoExercicio.execucoesRecomendadas}
          repeticoesMax={sessaoExercicio.execucoesMaximas ?? null}
          rirAlvo={sessaoExercicio.rirAlvo ?? null}
        />
      ) : null}

      {trackingType === 'reps_load' ? (
        <MetaDaSemana
          series={sessaoExercicio.seriesRecomendadas}
          repeticoes={sessaoExercicio.execucoesRecomendadas}
          cargaKg={sessaoExercicio.cargaPadrao}
          locale={locale}
        />
      ) : null}

      {trackingType === 'reps_load' && !sessaoExercicio.realizado
        && !ehCargaOpcional(sessaoExercicio.exercicioId) ? (
        <SugestaoDoBloco
          sessaoExercicioId={sessaoExercicio.id}
          repeticoes={sessaoExercicio.execucoesRecomendadas}
          repeticoesMax={sessaoExercicio.execucoesMaximas ?? null}
          locale={locale}
        />
      ) : null}

      {trackingType === 'reps_load' || cargaEhOpcional ? (
        <UltimaSessaoCard
          sessaoExercicioId={sessaoExercicio.id}
          series={series}
          locale={locale}
          exercicioId={sessaoExercicio.exercicioId}
          exercicioNome={sessaoExercicio.nomeSnapshot}
          cargaOpcional={cargaEhOpcional}
        />
      ) : null}

      {/* Registration form */}
      {!sessaoExercicio.realizado ? (
        <View style={styles.formCard}>
          {/* Series progress + media toggle (button must not depend on seriesRecomendadas) */}
          {(() => {
            const total = sessaoExercicio.seriesRecomendadas;
            const validCount = series.length;
            const allDone = total != null && validCount >= total;
            const dotCount = total != null ? Math.min(total, 12) : 0;
            const overflow = total != null && total > 12 ? total - 12 : 0;
            return (
              <View style={styles.seriesProgressSection}>
                <View style={styles.seriesProgressRow}>
                  {total != null ? (
                    <View style={styles.seriesProgressLeft}>
                      <View style={styles.seriesProgressDots}>
                        {Array.from({ length: dotCount }).map((_, i) => (
                          <View
                            key={i}
                            style={[styles.seriesProgressDot, i < validCount ? (allDone ? styles.seriesProgressDotDone : styles.seriesProgressDotFilled) : styles.seriesProgressDotEmpty]}
                          />
                        ))}
                        {overflow > 0 ? <Text style={styles.seriesProgressOverflow}>+{overflow}</Text> : null}
                      </View>
                      <Text style={[styles.seriesProgressLabel, allDone ? styles.seriesProgressLabelDone : null]}>
                        {validCount}/{total} {t('sessao.detalhe.seriesSuffix')}
                      </Text>
                    </View>
                  ) : (
                    <Text style={[styles.seriesProgressLabel, { marginLeft: 0 }]}>
                      {t('sessao.detalhe.seriesRegistradasCount', { count: validCount })}
                    </Text>
                  )}
                  <Pressable
                    onPress={() => setMediaVisible((v) => !v)}
                    style={({ pressed }) => [styles.mediaInlineBtn, pressed ? { opacity: 0.7 } : null]}
                  >
                    <Text style={styles.mediaInlineBtnIcon}>{mediaVisible ? '✕' : '▶'}</Text>
                    <Text style={styles.mediaInlineBtnText}>{mediaVisible ? t('sessao.common.fechar') : t('sessao.detalhe.verExecucao')}</Text>
                  </Pressable>
                </View>
              </View>
            );
          })()}

          {/* Suggestion — full-width above both carousels so alignment is unaffected */}
          {sugestao ? (
            <Pressable onPress={handleSugestao} style={({ pressed }) => [styles.sugestaoChip, pressed ? { opacity: 0.75 } : null]}>
              <Text style={styles.sugestaoText}>↑ {sugestaoLabel} — {sugestao.motivo}</Text>
            </Pressable>
          ) : null}

          {/* Cardio inputs — duration (min/sec) + intensity + optional distance */}
          {trackingType === 'cardio' ? (
            <View style={styles.textModeRow}>
              <View style={styles.textModeCol}>
                <Text style={styles.pickerLabel}>{t('sessao.detalhe.duracaoLabel')}</Text>
                <View style={styles.adjustRow}>
                  <TextInput
                    style={styles.cargaInput}
                    value={duracaoMinText}
                    onChangeText={(texto) => setDuracaoMinText(semZeroAEsquerda(texto, duracaoMinText))}
                    selectTextOnFocus
                    keyboardType="number-pad"
                    placeholder={t('sessao.detalhe.minPlaceholder')}
                    placeholderTextColor={c.inputPlaceholder}
                    textAlign="center"
                    editable={!isSubmittingSerie}
                  />
                  <TextInput
                    style={styles.cargaInput}
                    value={duracaoSecText}
                    onChangeText={(texto) => setDuracaoSecText(semZeroAEsquerda(texto, duracaoSecText))}
                    selectTextOnFocus
                    keyboardType="number-pad"
                    placeholder={t('sessao.detalhe.segPlaceholder')}
                    placeholderTextColor={c.inputPlaceholder}
                    textAlign="center"
                    editable={!isSubmittingSerie}
                  />
                </View>
              </View>
              <View style={styles.textModeCol}>
                <Text style={styles.pickerLabel}>{t('sessao.detalhe.intensidadeLabel')}</Text>
                <TextInput
                  style={styles.cargaInput}
                  value={intensidadeText}
                  onChangeText={(texto) => setIntensidadeText(semZeroAEsquerda(texto, intensidadeText))}
                  selectTextOnFocus
                  keyboardType="decimal-pad"
                  placeholder={t('sessao.detalhe.opcionalPlaceholder')}
                  placeholderTextColor={c.inputPlaceholder}
                  textAlign="center"
                  editable={!isSubmittingSerie}
                />
              </View>
              <View style={styles.textModeCol}>
                <Text style={styles.pickerLabel}>{t('sessao.detalhe.distanciaMLabel')}</Text>
                <TextInput
                  style={styles.cargaInput}
                  value={distanciaText}
                  onChangeText={(texto) => setDistanciaText(semZeroAEsquerda(texto, distanciaText))}
                  selectTextOnFocus
                  keyboardType="decimal-pad"
                  placeholder={t('sessao.detalhe.opcionalPlaceholder')}
                  placeholderTextColor={c.inputPlaceholder}
                  textAlign="center"
                  editable={!isSubmittingSerie}
                />
              </View>
            </View>
          ) : null}

          {/* Hold inputs — duration in seconds */}
          {trackingType === 'hold' ? (
            <View style={styles.textModeRow}>
              <View style={styles.textModeCol}>
                <Text style={styles.pickerLabel}>{t('sessao.detalhe.duracaoSegundosLabel')}</Text>
                <TextInput
                  style={styles.cargaInput}
                  value={holdSecText}
                  onChangeText={(texto) => setHoldSecText(semZeroAEsquerda(texto, holdSecText))}
                  selectTextOnFocus
                  keyboardType="number-pad"
                  placeholder="0"
                  placeholderTextColor={c.inputPlaceholder}
                  textAlign="center"
                  editable={!isSubmittingSerie}
                  autoFocus
                />
              </View>
            </View>
          ) : null}

          {/* Reps-only inputs */}
          {trackingType === 'reps_only' ? (
            <View style={styles.textModeRow}>
              <View style={styles.textModeCol}>
                <Text style={styles.pickerLabel}>{t('sessao.common.repsLabel')}</Text>
                <TextInput
                  style={styles.cargaInput}
                  value={repsOnlyText}
                  onChangeText={(texto) => setRepsOnlyText(semZeroAEsquerda(texto, repsOnlyText))}
                  selectTextOnFocus
                  keyboardType="number-pad"
                  placeholder="0"
                  placeholderTextColor={c.inputPlaceholder}
                  textAlign="center"
                  editable={!isSubmittingSerie}
                  autoFocus
                />
              </View>
            </View>
          ) : null}

          {cargaEhOpcional ? (
            <CampoCargaOpcional
              value={cargaText}
              onChangeText={mudarCargaText}
              editable={!isSubmittingSerie}
              erro={cargaErro}
              avisarPersonal={sessaoDeFicha}
              campoRef={campoCargaRef}
            />
          ) : null}

          {/* Pickers row — each column is independently carousel or text */}
          {trackingType === 'reps_load' ? (
          <View style={styles.textModeRow}>
            {/* Carga column */}
            {cargaMode === 'carousel' ? (
              <View style={styles.pickerCol}>
                <View style={styles.pickerLabelRow}>
                  <Text style={styles.pickerLabel}>{t('sessao.common.cargaKgLabel')}</Text>
                  <Pressable onPress={switchToText}>
                    <Text style={styles.modeToggleText}>{t('sessao.common.digitar')}</Text>
                  </Pressable>
                </View>
                <PickerCarousel
                  count={KG_VALUES.length}
                  selectedIndex={cargaIndex}
                  onChangeIndex={mudarCargaIndex}
                  formatItem={formatKgItem}
                />
              </View>
            ) : (
              <View style={styles.textModeCol}>
                <View style={styles.pickerLabelRow}>
                  <Text style={styles.pickerLabel}>{t('sessao.common.cargaKgLabel')}</Text>
                  <Pressable onPress={switchToCarousel}>
                    <Text style={styles.modeToggleText}>{t('sessao.common.rolar')}</Text>
                  </Pressable>
                </View>
                <TextInput
                  style={styles.cargaInput}
                  value={cargaText}
                  onChangeText={mudarCargaText}
                  selectTextOnFocus
                  keyboardType="decimal-pad"
                  placeholder="0"
                  placeholderTextColor={c.inputPlaceholder}
                  textAlign="center"
                  editable={!isSubmittingSerie}
                  autoFocus={pediuDigitar && repsMode !== 'text'}
                />
                <View style={styles.adjustRow}>
                  {([-5, -2.5, 2.5, 5] as const).map((delta) => (
                    <Pressable
                      key={delta}
                      onPress={() => adjustCarga(delta)}
                      disabled={isSubmittingSerie}
                      style={({ pressed }) => [styles.adjustBtn, pressed ? { opacity: 0.6 } : null]}
                    >
                      <Text style={styles.adjustBtnText}>{`${delta > 0 ? '+' : ''}${formatNumber(delta, locale)}`}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}

            {/* Reps column */}
            {repsMode === 'carousel' ? (
              <View style={styles.pickerCol}>
                <View style={styles.pickerLabelRow}>
                  <Text style={styles.pickerLabel}>{t('sessao.common.repsLabel')}</Text>
                  <Pressable onPress={switchRepsToText}>
                    <Text style={styles.modeToggleText}>{t('sessao.common.digitar')}</Text>
                  </Pressable>
                </View>
                <PickerCarousel
                  count={30}
                  selectedIndex={repsIndex}
                  onChangeIndex={mudarRepsIndex}
                  formatItem={formatRepsItem}
                />
              </View>
            ) : (
              <View style={styles.textModeCol}>
                <View style={styles.pickerLabelRow}>
                  <Text style={styles.pickerLabel}>{t('sessao.common.repsLabel')}</Text>
                  <Pressable onPress={switchRepsToCarousel}>
                    <Text style={styles.modeToggleText}>{t('sessao.common.rolar')}</Text>
                  </Pressable>
                </View>
                <TextInput
                  style={styles.cargaInput}
                  value={repsText}
                  onChangeText={(texto) => { repsTocadaRef.current = true; setRepsText(semZeroAEsquerda(texto, repsText)); }}
                  selectTextOnFocus
                  keyboardType="number-pad"
                  placeholder="0"
                  placeholderTextColor={c.inputPlaceholder}
                  textAlign="center"
                  editable={!isSubmittingSerie}
                  autoFocus={pediuDigitar}
                />
              </View>
            )}
          </View>
          ) : null}

          {/* Rest options */}
          <View style={styles.descansoSection}>
            <Text style={styles.pickerLabel}>{t('sessao.common.descanso')}</Text>
            <View style={styles.chipsRow}>
              {DESCANSO_PRESETS.map((preset) => {
                const active = descanso === preset.value && !isCustomDescanso;
                return (
                  <Pressable
                    key={String(preset.value)}
                    onPress={() => { escolherDescanso(preset.value); setCustomDescansoOpen(false); }}
                    style={[styles.chip, active ? styles.chipActive : null]}
                  >
                    <Text style={[styles.chipText, active ? styles.chipTextActive : null]}>{preset.value === null ? t('sessao.detalhe.descansoOff') : preset.label}</Text>
                  </Pressable>
                );
              })}
              <Pressable
                onPress={() => setCustomDescansoOpen((v) => !v)}
                style={[styles.chip, (customDescansoOpen || isCustomDescanso) ? styles.chipActive : null]}
              >
                <Text style={[styles.chipText, (customDescansoOpen || isCustomDescanso) ? styles.chipTextActive : null]}>
                  {isCustomDescanso ? `${descanso}s` : t('sessao.detalhe.descansoCustomChip')}
                </Text>
              </Pressable>
            </View>

            {customDescansoOpen ? (
              <View style={styles.customDescansoRow}>
                <TextInput
                  style={styles.customDescansoInput}
                  value={customDescansoText}
                  onChangeText={setCustomDescansoText}
                  keyboardType="number-pad"
                  placeholder={t('sessao.detalhe.segundosPlaceholder')}
                  placeholderTextColor={c.inputPlaceholder}
                  autoFocus
                />
                <Pressable onPress={handleConfirmCustomDescanso} style={styles.customDescansoOk}>
                  <Text style={styles.customDescansoOkText}>{t('common.ok')}</Text>
                </Pressable>
              </View>
            ) : null}
          </View>

          {/* Observation */}
          <TextInput
            style={styles.obsInput}
            placeholder={t('sessao.common.observacaoPlaceholder')}
            placeholderTextColor={c.inputPlaceholder}
            value={obs}
            onChangeText={setObs}
            editable={!isSubmittingSerie}
          />

          {/* Technique selector */}
          <MetodoSelector
            metodo={metodo}
            locale={locale}
            onChange={(novoMetodo) => {
              setMetodo(novoMetodo);
              void onAtualizarMetodo(sessaoExercicio.id, novoMetodo);
              if (precisaDegrauPrescrito(novoMetodo)) degrau2.prefillFrom(sessaoExercicio, novoMetodo);
            }}
          />

          {/* Degrau 2 prescrito — convite, não obrigação; só reps_load tem degrau (achado #7) */}
          {trackingType === 'reps_load' && precisaDegrauPrescrito(metodo) ? (
            <DegrauForm
              titulo={t('sessao.degrau.prescrito')}
              form={degrau2}
              showDescanso={mostraDescanso(metodo)}
            />
          ) : null}

          {formError ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.formError}>{formError}</Text> : null}

          <Pressable
            onPress={() => { void handleAdd(); }}
            disabled={isSubmittingSerie}
            style={({ pressed }) => [
              styles.addSerieBtn,
              pressed && !isSubmittingSerie ? { opacity: 0.85 } : null,
              isSubmittingSerie ? styles.addSerieBtnDisabled : null,
            ]}
          >
            <Text style={styles.addSerieBtnText}>
              {isSubmittingSerie && !gravacao.saindo ? t('sessao.common.registrando') : t('sessao.detalhe.registrarSerieBtn')}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => { if (!gravacao.emCurso() && !cargaImpedeConcluir()) confirmacaoConcluir.abrir(); }}
            disabled={isSubmittingSerie}
            style={({ pressed }) => [styles.concluirBtn, pressed ? { opacity: 0.75 } : null, isSubmittingSerie ? styles.addSerieBtnDisabled : null]}
          >
            <Text style={styles.concluirBtnText}>{t('sessao.common.concluirExercicioBtn')}</Text>
          </Pressable>

          {/* Afasta "Finalizar sessão" do "Concluir exercício" para não tocar errado (#165) */}
          <View testID="separador-navegacao" style={styles.separadorNavegacao} />

          <Pressable
            onPress={seguirAdiante}
            disabled={(isLastExercicio && !canFinalizar) || gravacao.saindo}
            accessibilityState={{ busy: gravacao.saindo, disabled: (isLastExercicio && !canFinalizar) || gravacao.saindo }}
            style={({ pressed }) => [
              styles.navegacaoBtn,
              isLastExercicio ? styles.navegacaoBtnFinalizar : styles.navegacaoBtnProximo,
              pressed ? { opacity: 0.85 } : null,
              ((isLastExercicio && !canFinalizar) || gravacao.saindo) ? { opacity: 0.4 } : null,
            ]}
          >
            <Text style={[styles.navegacaoBtnText, isLastExercicio ? styles.navegacaoBtnTextFinalizar : styles.navegacaoBtnTextProximo]}>
              {gravacao.saindo ? t('sessao.common.salvandoAguarde') : isLastExercicio ? t('sessao.common.finalizarSessao') : t('sessao.common.proximoExercicio')}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {/* Series list */}
      <SeriesRegistradasList
        series={series}
        trackingType={trackingType}
        realizado={sessaoExercicio.realizado}
        bestSerieId={bestSerieId}
        locale={locale}
        onDeleteSerie={onDeleteSerie}
        onUpdateSerie={onUpdateSerie}
        onRegistrarSegmento={onRegistrarSegmento}
        onRemoverSegmento={onRemoverSegmento}
      />
    </ScrollView>
    <ConfirmDialog
      visible={confirmacaoConcluir.visivel}
      title={t('sessao.detalhe.concluirTitle')}
      message={seriesAPreencher
        ? t('sessao.detalhe.concluirMessageAutoFill', { nome: exerciseNameLabel(sessaoExercicio.nomeSnapshot), count: seriesAPreencher.count, serie: seriesAPreencher.serie })
        : t('sessao.detalhe.concluirMessage', { nome: exerciseNameLabel(sessaoExercicio.nomeSnapshot) })}
      confirmLabel={t('sessao.common.concluir')}
      cancelLabel={t('common.cancel')}
      onConfirm={() => { void confirmacaoConcluir.confirmar(); }}
      onCancel={confirmacaoConcluir.cancelar}
    />
    {timer ? (
      <RestTimerBanner
        nome={exerciseNameLabel(sessaoExercicio.nomeSnapshot)}
        total={timer.total}
        runId={timer.runId}
        minimized={timerMinimized}
        onToggleMinimized={() => setTimerMinimized((v) => !v)}
        onSkip={skipTimer}
        onDone={() => setTimer(null)}
      />
    ) : null}
    </KeyboardAvoidingView>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.background },
    content: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 16, gap: 14 },

    metodoBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
    metodoBadgeText: { color: '#fff', fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4 },

    mediaToggleBtn: { flexDirection: 'row', alignSelf: 'flex-start', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: c.accentLight, borderWidth: 1, borderColor: c.accent },
    mediaToggleBtnIcon: { color: c.accentInk, fontSize: 12, fontWeight: '800' },
    mediaToggleBtnText: { color: c.accentInk, fontSize: 13, fontWeight: '700' },
    mediaInlineBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: c.accentLight, borderWidth: 1, borderColor: c.accent },
    mediaInlineBtnIcon: { color: c.accentInk, fontSize: 10, fontWeight: '800' },
    mediaInlineBtnText: { color: c.accentInk, fontSize: 11, fontWeight: '700' },
    sugestaoChip: { backgroundColor: c.accentLight, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: c.accent },
    sugestaoText: { color: c.accentInk, fontSize: 13, fontWeight: '700' },

    // Stats card
    statsCard: { backgroundColor: c.card, borderRadius: 20, padding: 16, gap: 10, borderWidth: 1, borderColor: c.cardBorder },
    statsSectionLabel: { color: c.textSecondary, fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8 },
    statsSeparator: { height: 1, backgroundColor: c.cardBorder },
    separadorNavegacao: { height: 1, backgroundColor: c.cardBorder, marginVertical: 12 },
    statsPills: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
    statsPillsMuted: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4, backgroundColor: c.cardAlt, borderRadius: 12 },
    statPill: { flex: 1, alignItems: 'center', gap: 2 },
    statDivider: { width: 1, height: 28, backgroundColor: c.cardBorder },
    statValue: { color: c.textPrimary, fontSize: 20, fontWeight: '800' },
    statValueMuted: { color: c.textSecondary, fontSize: 18, fontWeight: '700' },
    statLabel: { color: c.textSecondary, fontSize: 10, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.4 },
    // Largura da coluna inteira: com a largura só do texto, o Android cortava o último dígito ("×30" virava "×3").
    chartBarTopLabel: { color: c.textSecondary, fontSize: 10, fontWeight: '700', alignSelf: 'stretch', textAlign: 'center' },
    chartBar: { width: '100%', backgroundColor: c.accent, borderRadius: 5 },
    chartBarBotLabel: { color: c.textSecondary, fontSize: 10, alignSelf: 'stretch', textAlign: 'center' },
    chartBarXLabel: { color: c.textLabel, fontSize: 10, fontWeight: '700', alignSelf: 'stretch', textAlign: 'center' },
    barsContainer: { height: 80, flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
    barCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' },
    barLabelRow: { flexDirection: 'row', gap: 8 },
    barLabelCol: { flex: 1, alignItems: 'center', gap: 2 },

    seriesCard: { backgroundColor: c.card, borderRadius: 20, padding: 16, gap: 12, borderWidth: 1, borderColor: c.cardBorder },
    seriesHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    seriesTitle: { color: c.textPrimary, fontSize: 14, fontWeight: '700' },
    seriesSummaryChip: {
      backgroundColor: c.cardAlt,
      borderRadius: 8,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderWidth: 1,
      borderColor: c.cardBorder,
    },
    seriesSummaryText: { color: c.textSecondary, fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
    seriesList: { gap: 8 },
    serieRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.cardAlt, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9 },
    serieBadge: {
      width: 26,
      height: 26,
      borderRadius: 13,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.card,
      borderWidth: 1,
      borderColor: c.cardBorder,
    },
    serieBadgeBest: { backgroundColor: c.accent, borderColor: c.accent },
    serieBadgeText: { color: c.textSecondary, fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
    serieBadgeTextBest: { color: c.accentText },
    serieMetricCellRight: { width: 76, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'flex-end' },
    serieMetricCellLeft: { flexDirection: 'row', alignItems: 'baseline' },
    serieValue: { color: c.textPrimary, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
    serieValueBest: { color: c.accentInk },
    serieUnit: { color: c.textSecondary, fontSize: 11, fontWeight: '600' },
    serieBestStar: { color: c.accentInk, fontSize: 14, fontWeight: '800' },
    tipoBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
    tipoBadgeAquec: { backgroundColor: '#d4e8fc' },
    tipoBadgeValida: { backgroundColor: c.accentLight },
    tipoBadgeText: { fontSize: 11, fontWeight: '700', color: c.inputText },
    serieLabel: { flex: 1, color: c.textPrimary, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
    serieMetricRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
    serieTimes: { color: c.textSecondary, fontSize: 13, fontWeight: '600' },
    serieLabelBest: { color: c.accentInk, fontWeight: '800' },
    serieRowBest: { borderWidth: 1, borderColor: c.accent },
    serieObs: { color: c.textSecondary, fontSize: 12, flexShrink: 1 },
    deleteSerieBtn: { padding: 4 },
    deleteSerieBtnText: { color: c.error, fontSize: 15, fontWeight: '700' },

    formCard: { backgroundColor: c.card, borderRadius: 20, padding: 16, gap: 10, borderWidth: 1, borderColor: c.cardBorder },
    formTitle: { color: c.textPrimary, fontSize: 14, fontWeight: '700' },

    pickersRow: { flexDirection: 'row', gap: 12 },
    textModeRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
    pickerCol: { flex: 1, gap: 6 },
    textModeCol: { flex: 1, gap: 8 },
    pickerLabelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 20 },
    pickerLabel: { color: c.textSecondary, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
    modeToggleText: { color: c.accentInk, fontSize: 12, fontWeight: '700' },
    cargaInput: { height: 72, borderRadius: 14, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.inputBg, color: c.inputText, fontSize: 30, fontWeight: '700' },
    adjustRow: { flexDirection: 'row', gap: 6 },
    adjustBtn: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center', backgroundColor: c.cardAlt, borderWidth: 1, borderColor: c.cardBorder },
    adjustBtnText: { color: c.textPrimary, fontSize: 13, fontWeight: '700' },

    descansoSection: { gap: 8 },
    chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20, backgroundColor: c.card, borderWidth: 1, borderColor: c.cardBorder },
    chipActive: { backgroundColor: c.accent, borderColor: c.accent },
    chipText: { color: c.textSecondary, fontSize: 13, fontWeight: '600' },
    chipTextActive: { color: c.accentText, fontWeight: '700' },
    customDescansoRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
    customDescansoInput: { flex: 1, height: 44, borderRadius: 12, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.inputBg, paddingHorizontal: 12, color: c.inputText, fontSize: 15 },
    customDescansoOk: { backgroundColor: c.accent, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 10 },
    customDescansoOkText: { color: c.accentText, fontSize: 14, fontWeight: '700' },

    tecnicaSection: { gap: 8 },
    tecnicaChipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    tecnicaChip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 20, backgroundColor: c.card, borderWidth: 1, borderColor: c.cardBorder },
    tecnicaChipNormal: { backgroundColor: c.accent, borderColor: c.accent },
    tecnicaChipText: { color: c.textSecondary, fontSize: 13, fontWeight: '600' },
    tecnicaChipTextNormal: { color: c.accentText, fontWeight: '700' },
    tecnicaChipTextActive: { color: '#fff', fontWeight: '700' },
    tecnicaDescricao: { color: c.textSecondary, fontSize: 12, fontStyle: 'italic', paddingHorizontal: 2 },
    obsInput: { minHeight: 40, paddingVertical: 8, borderRadius: 12, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.inputBg, paddingHorizontal: 12, color: c.inputText, fontSize: 14 },
    formError: { color: c.error, fontSize: 13 },
    addSerieBtn: { backgroundColor: c.textPrimary, borderRadius: 14, paddingVertical: 11, alignItems: 'center' },
    addSerieBtnDisabled: { opacity: 0.6 },
    addSerieBtnText: { color: c.background, fontSize: 15, fontWeight: '800' },
    concluirBtn: { borderRadius: 14, paddingVertical: 10, alignItems: 'center', borderWidth: 1.5, borderColor: c.success },
    concluirBtnText: { color: c.success, fontSize: 14, fontWeight: '700' },
    seriesProgressSection: { gap: 4, paddingBottom: 4, borderBottomWidth: 1, borderBottomColor: c.cardBorder },
    seriesProgressRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    seriesProgressLeft: { flexDirection: 'row', alignItems: 'center' },
    seriesProgressDots: { flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' },
    seriesProgressDot: { width: 12, height: 12, borderRadius: 6 },
    seriesProgressDotFilled: { backgroundColor: c.accent },
    seriesProgressDotDone: { backgroundColor: c.success },
    seriesProgressDotEmpty: { backgroundColor: c.cardBorder },
    seriesProgressOverflow: { color: c.textSecondary, fontSize: 11, fontWeight: '700' },
    seriesProgressLabel: { color: c.textSecondary, fontSize: 13, fontWeight: '700', marginLeft: 8 },
    seriesProgressLabelDone: { color: c.success },
    seriesProgressComplete: { color: c.success, fontSize: 12, fontWeight: '700' },
    navegacaoBtn: { borderRadius: 14, paddingVertical: 11, alignItems: 'center' },
    navegacaoBtnProximo: { backgroundColor: c.cardAlt, borderWidth: 1.5, borderColor: c.accent },
    navegacaoBtnFinalizar: { backgroundColor: c.accent },
    navegacaoBtnText: { fontSize: 15, fontWeight: '800' },
    navegacaoBtnTextProximo: { color: c.accentInk },
    navegacaoBtnTextFinalizar: { color: c.accentText },
    retomarBtn: { marginTop: 10, backgroundColor: c.card, borderWidth: 1, borderColor: c.cardBorder },
    retomarBtnText: { color: c.textSecondary },
  });
}
