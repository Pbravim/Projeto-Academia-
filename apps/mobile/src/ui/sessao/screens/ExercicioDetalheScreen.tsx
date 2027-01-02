import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type { RegistrarSegmentoInput } from '../../../application/sessoes/use-cases/RegistrarSegmentoUseCase';
import type { RegistrarSerieInput } from '../../../application/sessoes/use-cases/RegistrarSerieUseCase';
import type { SugestaoProgressao } from '../../../application/sessoes/use-cases/SugerirProgressaoUseCase';
import type { SerieComSegmentos } from '../../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import { ehCargaOpcional } from '../../../domain/exercises/cargaOpcional';
import { melhorSerieDaSessaoId } from '../../../domain/progressao/melhorSerie';
import type { SessaoExercicioPrimitives } from '../../../domain/sessoes/entities/SessaoExercicio';

type MetodoSessao = SessaoExercicioPrimitives['metodo'];

import { PickerCarousel } from '../components/PickerCarousel';
import { RestTimerBanner } from '../components/RestTimerBanner';
import { MetodoSelector } from '../components/MetodoSelector';
import { DegrauForm } from '../components/DegrauForm';
import { ExercicioHeader } from '../components/ExercicioHeader';
import { SeriesRegistradasList } from '../components/SeriesRegistradasList';
import { UltimaSessaoCard } from '../components/UltimaSessaoCard';
import { AlvoDaFicha } from '../components/AlvoDaFicha';
import { MetaDaSemana } from '../components/MetaDaSemana';
import { SugestaoDoBloco } from '../components/SugestaoDoBloco';
import { SugestaoDeProgressao } from '../components/SugestaoDeProgressao';
import { BotaoVerExecucao } from '../components/BotaoVerExecucao';
import { useSituacaoDoBloco, useSugestaoDoBloco } from '../hooks/useSugestaoDoBloco';
import { escolherSugestaoDeCarga } from '../../../application/sessoes/escolherSugestaoDeCarga';
import { CampoCargaOpcional } from '../components/CampoCargaOpcional';
import { useConfirmacaoUnica } from '../hooks/useConfirmacaoUnica';
import { useDegrauForm } from '../hooks/useDegrauForm';
import { useFormularioDaSerie } from '../hooks/useFormularioDaSerie';
import { type GravacoesEmCurso, type ResultadoGravacao, useGravacaoUnica } from '../hooks/useGravacaoUnica';
import type { ResultadoDaSerie } from '../hooks/useSessaoAtivaController';
import { formatFaixa } from '../../treinos/presenters/faixaReps';
import { precisaDegrauPrescrito, mostraDescanso, formatSerieMetric } from '../presenters/segmentosPresentation';
import { formatDuracao } from '../../shared/degrauFormatters';
import { exerciseNameLabel } from '../../exercises/exerciseNameLabel';
import { ExerciseMediaViewer } from '../../exercises/components/ExerciseMediaViewer';
import { ConfirmDialog } from '../../shared/components/ConfirmDialog';
import { useAndroidBack } from '../../shared/hooks/useAndroidBack';
import { useTheme } from '../../shared/theme';
import { useFecharComVoltar, useVoltarDaSubtela } from '../../shared/voltar';
import { useLocale, useT } from '../../shared/i18n';
import { formatNumber } from '../../shared/i18n/formatters';
import { KG_VALUES } from '../cargaValues';
import { REPS_NO_SELETOR } from '../estadoDoFormulario';
import {
  seriesQueFaltam, seriesQueSeraoGravadas, textoDoQueSeraGravado, validarSerie, type TipoDeRegistro,
} from '../formularioDaSerie';
import { lerCargaOpcional } from '../valoresDoFormulario';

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

  const trackingType = sessaoExercicio.trackingTypeSnapshot as TipoDeRegistro;
  const formulario = useFormularioDaSerie(sessaoExercicio, series, locale);
  const { estado, cargaEhOpcional, mudar } = formulario;
  const aceitaBloco = trackingType === 'reps_load' && !ehCargaOpcional(sessaoExercicio.exercicioId);
  const doBloco = useSugestaoDoBloco(sessaoExercicio.id, sessaoExercicio.execucoesRecomendadas, sessaoExercicio.execucoesMaximas ?? null);
  const situacaoDoBloco = useSituacaoDoBloco(sessaoExercicio.id);
  const escolhida = escolherSugestaoDeCarga(aceitaBloco ? doBloco : null, sugestao, aceitaBloco ? situacaoDoBloco : undefined);
  const scrollRef = useRef<ScrollView>(null);

  const [mediaVisible, setMediaVisible] = useState(false);

  const descansoInicial = descansoEscolhido !== undefined ? descansoEscolhido : sessaoExercicio.tempoDescansoSegundos ?? null;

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
  const [timer, setTimer] = useState<TimerState | null>(null);
  const [timerMinimized, setTimerMinimized] = useState(false);
  const timerRunIdRef = useRef(0);

  useEffect(() => {
    // "Próximo exercício" troca o conteúdo sem desmontar a tela: a rolagem volta ao topo.
    scrollRef.current?.scrollTo?.({ y: 0, animated: false });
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
  /** Grava e só então limpa o formulário e inicia o descanso; na falha, mostra o erro e mantém o que foi digitado. */
  const enviarSerie = async (input: RegistrarSerieInput): Promise<ResultadoGravacao> => {
    const resultado = await onRegistrarSerie(input);
    if (typeof resultado === 'object') {
      formulario.envioFalhou();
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
    const validacao = validarSerie(trackingType, cargaEhOpcional, formulario.valoresDigitados());
    if (!validacao.ok) {
      const { campo, chave } = validacao.erro;
      if (cargaEhOpcional && campo === 'carga') formulario.mostrarCargaInvalida(t(chave));
      else setFormError(t(chave));
      return 'falhou';
    }
    if (trackingType === 'hold' || trackingType === 'reps_only') formulario.marcarCargaEnviada(series.length);

    // Degrau 2 preenchido porém inválido bloqueia o registro (vazio = convite, sem bloqueio) — achado #1 (r1).
    const comDegrau = trackingType !== 'cardio' && trackingType !== 'hold' && trackingType !== 'reps_only';
    const { input: degrau2Input, error: degrau2Error } = comDegrau && precisaDegrauPrescrito(metodo)
      ? degrau2.parse()
      : { input: null, error: null };
    if (degrau2Error) return 'falhou';

    return enviarSerie({
      sessaoExercicioId: sessaoExercicio.id,
      ...validacao.valores,
      observacao: obs,
      segmentos: degrau2Input ? [degrau2Input] : undefined,
    });
  };
  const handleAdd = () => gravacao.gravar(registrarSerie);

  const formatKgItem = useCallback((i: number) => formatNumber(KG_VALUES[i], locale), [locale]);
  const formatRepsItem = useCallback((i: number) => String(i + 1), []);

  // O que o "Concluir exercício" vai registrar sozinho: a mesma lista serve à confirmação e à gravação.
  const seriesDoConcluir = () => seriesQueSeraoGravadas({
    tipo: trackingType,
    cargaOpcional: cargaEhOpcional,
    exercicio: sessaoExercicio,
    valores: formulario.valoresDigitados(),
    registradas: series.length,
    cargasDeHoje: series.filter((s) => s.tipoSerie === 'valida').map((s) => s.cargaKg || null),
    historico: formulario.historico,
  });
  const seriesAPreencher = textoDoQueSeraGravado(trackingType, cargaEhOpcional, seriesDoConcluir(), locale, formatNumber);

  /** As séries que faltam levariam a carga do campo: sem uma que valha, nada é gravado. */
  const cargaImpedeConcluir = (): boolean => {
    const impede = cargaEhOpcional && seriesQueFaltam(sessaoExercicio.seriesRecomendadas, series.length) > 0
      && Number.isNaN(lerCargaOpcional(estado.cargaTexto));
    if (impede) formulario.mostrarCargaInvalida(t('sessao.detalhe.cargaInvalida'));
    return impede;
  };

  // Completa as series que faltam (com os valores atuais do formulario) e marca o exercicio como realizado.
  const concluirExercicio = async (): Promise<ResultadoGravacao> => {
    if (cargaImpedeConcluir()) return 'falhou';
    setFormError(null);
    formulario.marcarCargaEnviada(series.length);
    const inputs = seriesDoConcluir().map((valores) => ({ sessaoExercicioId: sessaoExercicio.id, ...valores, observacao: '' }));
    if (inputs.length > 0 && (await onRegistrarSeriesEmLote(inputs)) === false) {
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
      ref={scrollRef}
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

      {aceitaBloco && !sessaoExercicio.realizado ? (
        <SugestaoDoBloco
          sessaoExercicioId={sessaoExercicio.id}
          repeticoes={sessaoExercicio.execucoesRecomendadas}
          repeticoesMax={sessaoExercicio.execucoesMaximas ?? null}
          locale={locale}
          onUsar={(cargaKg, repeticoes) => formulario.usar({ origem: 'bloco', cargaKg, repeticoes })}
          disabled={isSubmittingSerie}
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
                  <BotaoVerExecucao mediaOnline={mediaOnline} mediaLocal={mediaLocal} aberto={mediaVisible} onPress={() => setMediaVisible((v) => !v)} />
                </View>
              </View>
            );
          })()}

          {/* Suggestion — full-width above both carousels so alignment is unaffected */}
          {escolhida?.origem === 'progressao' ? (
            <SugestaoDeProgressao sugestao={escolhida.sugestao} cargaPadrao={sessaoExercicio.cargaPadrao} onUsar={() => formulario.usar({ origem: 'progressao', cargaKg: sugestao!.cargaSugerida })} disabled={isSubmittingSerie} />
          ) : null}

          {/* Cardio inputs — duration (min/sec) + intensity + optional distance */}
          {trackingType === 'cardio' ? (
            <View style={styles.textModeRow}>
              <View style={styles.textModeCol}>
                <Text style={styles.pickerLabel}>{t('sessao.detalhe.duracaoLabel')}</Text>
                <View style={styles.adjustRow}>
                  <TextInput
                    style={styles.cargaInput}
                    value={estado.duracaoMin}
                    onChangeText={(texto) => mudar('duracaoMin', texto)}
                    selectTextOnFocus
                    keyboardType="number-pad"
                    placeholder={t('sessao.detalhe.minPlaceholder')}
                    placeholderTextColor={c.inputPlaceholder}
                    textAlign="center"
                    editable={!isSubmittingSerie}
                  />
                  <TextInput
                    style={styles.cargaInput}
                    value={estado.duracaoSeg}
                    onChangeText={(texto) => mudar('duracaoSeg', texto)}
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
                  value={estado.intensidade}
                  onChangeText={(texto) => mudar('intensidade', texto)}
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
                  value={estado.distancia}
                  onChangeText={(texto) => mudar('distancia', texto)}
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
                  value={estado.holdSeg}
                  onChangeText={(texto) => mudar('hold', texto)}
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
                  value={estado.repsSoTexto}
                  onChangeText={(texto) => mudar('repsSo', texto)}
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
              value={estado.cargaTexto}
              onChangeText={(texto) => mudar('carga', texto)}
              editable={!isSubmittingSerie}
              erro={estado.cargaErro}
              avisarPersonal={sessaoDeFicha}
              campoRef={formulario.campoCargaRef}
            />
          ) : null}

          {/* Pickers row — each column is independently carousel or text */}
          {trackingType === 'reps_load' ? (
          <View style={styles.textModeRow}>
            {/* Carga column */}
            {estado.cargaModo === 'carousel' ? (
              <View style={styles.pickerCol}>
                <View style={styles.pickerLabelRow}>
                  <Text style={styles.pickerLabel}>{t('sessao.common.cargaKgLabel')}</Text>
                  <Pressable onPress={() => formulario.usarTexto('carga')}>
                    <Text style={styles.modeToggleText}>{t('sessao.common.digitar')}</Text>
                  </Pressable>
                </View>
                <PickerCarousel
                  count={KG_VALUES.length}
                  selectedIndex={estado.cargaIndice}
                  onChangeIndex={formulario.rolarCarga}
                  formatItem={formatKgItem}
                />
              </View>
            ) : (
              <View style={styles.textModeCol}>
                <View style={styles.pickerLabelRow}>
                  <Text style={styles.pickerLabel}>{t('sessao.common.cargaKgLabel')}</Text>
                  <Pressable onPress={() => formulario.usarSeletor('carga')}>
                    <Text style={styles.modeToggleText}>{t('sessao.common.rolar')}</Text>
                  </Pressable>
                </View>
                <TextInput
                  style={styles.cargaInput}
                  value={estado.cargaTexto}
                  onChangeText={(texto) => mudar('carga', texto)}
                  selectTextOnFocus
                  keyboardType="decimal-pad"
                  placeholder="0"
                  placeholderTextColor={c.inputPlaceholder}
                  textAlign="center"
                  editable={!isSubmittingSerie}
                  autoFocus={estado.pediuDigitar && estado.repsModo !== 'text'}
                />
                <View style={styles.adjustRow}>
                  {([-5, -2.5, 2.5, 5] as const).map((delta) => (
                    <Pressable
                      key={delta}
                      onPress={() => formulario.passo(delta)}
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
            {estado.repsModo === 'carousel' ? (
              <View style={styles.pickerCol}>
                <View style={styles.pickerLabelRow}>
                  <Text style={styles.pickerLabel}>{t('sessao.common.repsLabel')}</Text>
                  <Pressable onPress={() => formulario.usarTexto('reps')}>
                    <Text style={styles.modeToggleText}>{t('sessao.common.digitar')}</Text>
                  </Pressable>
                </View>
                <PickerCarousel
                  count={REPS_NO_SELETOR}
                  selectedIndex={estado.repsIndice}
                  onChangeIndex={formulario.rolarReps}
                  formatItem={formatRepsItem}
                />
              </View>
            ) : (
              <View style={styles.textModeCol}>
                <View style={styles.pickerLabelRow}>
                  <Text style={styles.pickerLabel}>{t('sessao.common.repsLabel')}</Text>
                  <Pressable onPress={() => formulario.usarSeletor('reps')}>
                    <Text style={styles.modeToggleText}>{t('sessao.common.rolar')}</Text>
                  </Pressable>
                </View>
                <TextInput
                  style={styles.cargaInput}
                  value={estado.repsTexto}
                  onChangeText={(texto) => mudar('reps', texto)}
                  selectTextOnFocus
                  keyboardType="number-pad"
                  placeholder="0"
                  placeholderTextColor={c.inputPlaceholder}
                  textAlign="center"
                  editable={!isSubmittingSerie}
                  autoFocus={estado.pediuDigitar}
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


    formCard: { backgroundColor: c.card, borderRadius: 20, padding: 16, gap: 10, borderWidth: 1, borderColor: c.cardBorder },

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
