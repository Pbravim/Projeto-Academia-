import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type { SessaoExercicioComSeries } from '../../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import type { RegistrarSegmentoInput } from '../../../application/sessoes/use-cases/RegistrarSegmentoUseCase';
import type { RegistrarSerieInput } from '../../../application/sessoes/use-cases/RegistrarSerieUseCase';
import type { SugestaoProgressao } from '../../../application/sessoes/use-cases/SugerirProgressaoUseCase';
import type { SessaoExercicioPrimitives } from '../../../domain/sessoes/entities/SessaoExercicio';
import { parseDecimalInput } from '../../../shared/utils/parseDecimalInput';
import { exerciseNameLabel } from '../../exercises/exerciseNameLabel';
import { muscleGroupLabel } from '../../exercises/muscleGroupLabel';
import { ConfirmDialog } from '../../shared/components/ConfirmDialog';
import { useAndroidBack } from '../../shared/hooks/useAndroidBack';
import { useLocale, useT } from '../../shared/i18n';
import { type AppLocale,translate } from '../../shared/i18n/core';
import { formatNumber } from '../../shared/i18n/formatters';
import { useTheme } from '../../shared/theme';
import { useFecharComVoltar, useVoltarDaSubtela } from '../../shared/voltar';
import { cargaEstaNoSeletor, KG_VALUES, kgToIndex } from '../cargaValues';
import { NotasDaCargaOpcional } from '../components/CampoCargaOpcional';
import { DegrauForm } from '../components/DegrauForm';
import { MetodoSelector } from '../components/MetodoSelector';
import { PickerCarousel } from '../components/PickerCarousel';
import { RestTimerBanner } from '../components/RestTimerBanner';
import { DegrauChip } from '../components/SerieRow';
import { useConfirmacaoUnica } from '../hooks/useConfirmacaoUnica';
import { parseDegrauInput, useDegrauForm } from '../hooks/useDegrauForm';
import { useEnvioUnico } from '../hooks/useEnvioUnico';
import { type GravacoesEmCurso, type ResultadoGravacao, useGravacaoUnica } from '../hooks/useGravacaoUnica';
import { formatSerieMetric, mostraDescanso, precisaDegrauPrescrito } from '../presenters/segmentosPresentation';
import { aceitaCargaOpcional, cargaParaCampo, lerCargaOpcional, semZeroAEsquerda, valoresIniciais } from '../valoresDoFormulario';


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

function grupoLabel(count: number, locale: AppLocale): string {
  if (count === 2) return translate(locale, 'sessao.grupo.biSet');
  if (count === 3) return translate(locale, 'sessao.grupo.triSet');
  return translate(locale, 'sessao.grupo.circuito');
}

interface TimerState { total: number; runId: number }

interface Props {
  grupoItens: SessaoExercicioComSeries[];
  grupoColor: string;
  sugestoes: Record<string, SugestaoProgressao | null>;
  isLastExercicio: boolean;
  canFinalizar?: boolean;
  onRegistrarSeriesEmLote: (inputs: RegistrarSerieInput[]) => Promise<boolean | void>;
  onDeleteSeries: (serieIds: string[]) => Promise<void>;
  /** `false`: algum não gravou. */
  onToggleRealizadoGrupo: (sessaoExercicioIds: string[]) => Promise<boolean | void>;
  onAbrirSubstituicao: (sessaoExercicioId: string) => Promise<void>;
  onAtualizarMetodo: (sessaoExercicioId: string, metodo: SessaoExercicioPrimitives['metodo']) => Promise<void>;
  onRegistrarSegmento: (input: RegistrarSegmentoInput) => Promise<boolean>;
  onRemoverSegmento: (id: string) => Promise<void>;
  onProximoExercicio: () => void;
  /** A espera dela aparece no botão. */
  onFinalizarSessao: () => void | Promise<void>;
  onBack: () => void;
  /** Descanso escolhido antes neste grupo, nesta sessão; `undefined` = ainda não escolheu. */
  descansoEscolhido?: number | null;
  onEscolherDescanso?: (sessaoExercicioId: string, segundos: number | null) => void;
  /** A sessão veio de uma ficha do personal: a carga opcional não é enviada a ele. */
  sessaoDeFicha?: boolean;
  /**
   * Registro que falhou no meio: quantas séries cada exercício teria com ele completo. Fica com quem abre a tela,
   * porque ela desmonta ao voltar e a retomada se perderia.
   */
  registroIncompleto?: Map<string, number> | null;
  /** Gravações em curso da sessão: reabrir o grupo durante uma delas não deixa gravar de novo. */
  gravacoes?: GravacoesEmCurso;
  onRegistroIncompleto?: (primeiroSessaoExercicioId: string, alvos: Map<string, number> | null) => void;
}

export function BiSetDetalheScreen({
  grupoItens,
  grupoColor,
  sugestoes,
  isLastExercicio,
  canFinalizar = true,
  onRegistrarSeriesEmLote,
  onDeleteSeries,
  onToggleRealizadoGrupo,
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
  registroIncompleto = null,
  onRegistroIncompleto,
  gravacoes,
}: Props) {
  const c = useTheme();
  const locale = useLocale();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  useAndroidBack(useVoltarDaSubtela(onBack));

  // Lidos só na montagem: cada exercício abre na última série desta sessão ou na prescrição.
  const [iniciais] = useState(() => grupoItens.map((item) => valoresIniciais(item.sessaoExercicio, item.series)));
  const [cargaModes, setCargaModes] = useState<Array<'carousel' | 'text'>>(() =>
    iniciais.map((v) => (v.daUltimaSerie && v.cargaKg != null && !cargaEstaNoSeletor(v.cargaKg) ? 'text' : 'carousel'))
  );
  const [cargaIndexes, setCargaIndexes] = useState<number[]>(() =>
    iniciais.map((v) => (v.cargaKg != null ? kgIndexFor(v.cargaKg) : 0))
  );
  /** Só a carga opcional usa o separador do idioma; a obrigatória segue com ponto, como na tela de um exercício. */
  const textoDaCarga = (i: number, cargaKg: number) =>
    (aceitaCargaOpcional(grupoItens[i].sessaoExercicio) ? cargaParaCampo(cargaKg, locale) : String(cargaKg));
  const [cargaTexts, setCargaTexts] = useState<string[]>(() => iniciais.map((v, i) => textoDaCarga(i, v.cargaKg ?? 0)));
  /** Exercício cuja carga opcional não vale: o erro aparece junto ao campo dele. */
  const [cargaInvalidaIdx, setCargaInvalidaIdx] = useState<number | null>(null);
  const [repsModes, setRepsModes] = useState<Array<'carousel' | 'text'>>(() =>
    iniciais.map((v) => (v.daUltimaSerie && (v.repeticoes ?? 0) > 30 ? 'text' : 'carousel'))
  );
  // O teclado só sobe quando a pessoa pede para digitar, não ao abrir a tela.
  const [pediuDigitar, setPediuDigitar] = useState(false);
  const [repsIndexes, setRepsIndexes] = useState<number[]>(() =>
    iniciais.map((v) => Math.max(0, Math.min((v.repeticoes ?? 8) - 1, 29)))
  );
  const [repsTexts, setRepsTexts] = useState<string[]>(() =>
    iniciais.map((v) => String(v.repeticoes ?? 8))
  );

  // Degrau 2 prescrito por exercicio (drop_set/rest_pause) — convite, nao obrigacao.
  const [degrau2CargaTexts, setDegrau2CargaTexts] = useState<string[]>(() => grupoItens.map(() => ''));
  const [degrau2RepsTexts, setDegrau2RepsTexts] = useState<string[]>(() =>
    grupoItens.map((item) => String(item.sessaoExercicio.execucoesRecomendadas ?? 8))
  );
  const [degrau2DescansoTexts, setDegrau2DescansoTexts] = useState<string[]>(() =>
    grupoItens.map((item) => (item.sessaoExercicio.metodo === 'rest_pause' ? '15' : ''))
  );
  const [degrau2Errors, setDegrau2Errors] = useState<Array<string | null>>(() => grupoItens.map(() => null));

  const [descanso, setDescanso] = useState<number | null>(
    descansoEscolhido !== undefined ? descansoEscolhido : grupoItens[0]?.sessaoExercicio.tempoDescansoSegundos ?? null
  );
  const escolherDescanso = (segundos: number | null) => {
    setDescanso(segundos);
    if (grupoItens[0]) onEscolherDescanso?.(grupoItens[0].sessaoExercicio.id, segundos);
  };
  const [obs, setObs] = useState('');

  // "+ degrau" inline por linha do set pareado — um por vez.
  const [degrauAberto, setDegrauAberto] = useState<{ exIdx: number; setIdx: number } | null>(null);
  const degrauInline = useDegrauForm(locale);
  const degrauNovo = useEnvioUnico();
  const degrauVisivel = degrauAberto !== null && grupoItens[degrauAberto.exIdx]?.series[degrauAberto.setIdx] !== undefined;
  useFecharComVoltar(degrauVisivel, () => setDegrauAberto(null));
  const [formError, setFormError] = useState<string | null>(null);
  const gravacao = useGravacaoUnica(grupoItens[0]?.sessaoExercicio.id ?? '', gravacoes);
  const isSubmitting = gravacao.gravando;
  const [deletingSetIndexes, setDeletingSetIndexes] = useState<Set<number>>(new Set());

  // Countdown vive no RestTimerBanner — ver comentário em ExercicioDetalheScreen.
  const [timer, setTimer] = useState<TimerState | null>(null);
  const [timerMinimized, setTimerMinimized] = useState(false);
  const timerRunIdRef = useRef(0);

  const startTimer = (segundos: number) => {
    setTimerMinimized(true); // começa pequeno, como em ExercicioDetalheScreen
    timerRunIdRef.current += 1;
    setTimer({ total: segundos, runId: timerRunIdRef.current });
  };

  const skipTimer = () => {
    setTimer(null);
  };

  const updateArr = <T,>(setter: React.Dispatch<React.SetStateAction<T[]>>, i: number, val: T) =>
    setter((prev) => { const next = [...prev]; next[i] = val; return next; });

  const setMode = (setter: React.Dispatch<React.SetStateAction<Array<'carousel' | 'text'>>>, i: number, val: 'carousel' | 'text') =>
    setter((prev) => { const next = [...prev]; next[i] = val; return next; });

  /** Carga do formulário; na opcional, vazio é 0, que a série grava como "sem carga". */
  const lerCarga = (i: number): number => {
    if (aceitaCargaOpcional(grupoItens[i].sessaoExercicio)) return lerCargaOpcional(cargaTexts[i]) ?? 0;
    return parseDecimalInput(cargaTexts[i]);
  };
  const cargaDoFormulario = (i: number) => (cargaModes[i] === 'carousel' ? KG_VALUES[cargaIndexes[i]] : lerCarga(i));
  /** Carga opcional que não vale, no primeiro exercício de `indices` que tiver uma: mostra o erro no campo dele. */
  const recusarCargaInvalida = (indices: number[]): boolean => {
    const invalida = indices.find((i) => aceitaCargaOpcional(grupoItens[i].sessaoExercicio) && Number.isNaN(cargaDoFormulario(i)));
    setCargaInvalidaIdx(invalida ?? null);
    return invalida !== undefined;
  };

  const switchCargaToText = (i: number) => {
    updateArr(setCargaTexts, i, textoDaCarga(i, KG_VALUES[cargaIndexes[i]]));
    setMode(setCargaModes, i, 'text');
  };
  const switchCargaToCarousel = (i: number) => {
    const num = lerCarga(i);
    if (Number.isFinite(num) && num >= 0) updateArr(setCargaIndexes, i, kgIndexFor(num));
    setCargaInvalidaIdx(null);
    setMode(setCargaModes, i, 'carousel');
  };
  const switchRepsToText = (i: number) => {
    setPediuDigitar(true);
    updateArr(setRepsTexts, i, String(repsIndexes[i] + 1));
    setMode(setRepsModes, i, 'text');
  };
  const switchRepsToCarousel = (i: number) => {
    const num = parseInt(repsTexts[i], 10);
    if (Number.isInteger(num) && num >= 1 && num <= 30) updateArr(setRepsIndexes, i, num - 1);
    setMode(setRepsModes, i, 'carousel');
  };
  const adjustCarga = (i: number, delta: number) => {
    const current = parseDecimalInput(cargaTexts[i]);
    const base = Number.isFinite(current) && current >= 0 ? current : 0;
    updateArr(setCargaTexts, i, textoDaCarga(i, Math.max(0, Math.round((base + delta) * 10) / 10)));
    setCargaInvalidaIdx(null);
  };

  const parseDegrau2 = (i: number) => {
    const result = parseDegrauInput(
      {
        cargaText: degrau2CargaTexts[i] ?? '',
        repsText: degrau2RepsTexts[i] ?? '',
        descansoText: degrau2DescansoTexts[i] ?? '',
      },
      locale,
      // Degrau 2 prescrito: reps já vem do template, só a carga sinaliza convite (achado #1, r2).
      { cargaVaziaEhConvite: true },
    );
    updateArr<string | null>(setDegrau2Errors, i, result.error);
    return result;
  };

  /** Exercícios do grupo que ainda não chegaram à quantidade de séries de `alvos`. */
  const falta = (alvos: Map<string, number>) => grupoItens.flatMap(({ sessaoExercicio: se, series }, i) =>
    (series.length < (alvos.get(se.id) ?? 0) ? [i] : []));
  const indicesDaRetomada = registroIncompleto ? falta(registroIncompleto) : [];

  const registrarConjunto = async (): Promise<ResultadoGravacao> => {
    setFormError(null);
    // Depois de uma falha no meio, repetir grava só o que faltou, sem duplicar o que já entrou.
    const alvos = registroIncompleto && indicesDaRetomada.length > 0 ? registroIncompleto
      : new Map(grupoItens.map(({ sessaoExercicio: se, series }) => [se.id, series.length + 1]));
    const indices = falta(alvos);
    if (recusarCargaInvalida(indices)) return 'falhou';
    const inputs: RegistrarSerieInput[] = [];
    for (const i of indices) {
      const item = grupoItens[i];
      const cargaNum = cargaDoFormulario(i);
      if (!Number.isFinite(cargaNum) || cargaNum < 0) {
        setFormError(t('sessao.biset.cargaInvalidaPara', { nome: exerciseNameLabel(item.sessaoExercicio.nomeSnapshot) }));
        return 'falhou';
      }
      const repsNum = repsModes[i] === 'carousel'
        ? repsIndexes[i] + 1
        : parseInt(repsTexts[i], 10);
      if (!Number.isInteger(repsNum) || repsNum < 1) {
        setFormError(t('sessao.biset.repsInvalidasPara', { nome: exerciseNameLabel(item.sessaoExercicio.nomeSnapshot) }));
        return 'falhou';
      }
      let degrau2Input: { cargaKg: number; repeticoes: number; descansoSegundos?: number } | null = null;
      if (precisaDegrauPrescrito(item.sessaoExercicio.metodo)) {
        const degrau2Result = parseDegrau2(i);
        if (degrau2Result.error) {
          // Degrau 2 preenchido porém inválido: bloqueia o registro (não é convite vazio) — achado #1.
          return 'falhou';
        }
        degrau2Input = degrau2Result.input;
      }
      inputs.push({
        sessaoExercicioId: item.sessaoExercicio.id,
        cargaKg: cargaNum,
        repeticoes: repsNum,
        observacao: obs,
        segmentos: degrau2Input ? [degrau2Input] : undefined,
      });
    }
    if ((await onRegistrarSeriesEmLote(inputs)) === false) {
      onRegistroIncompleto?.(grupoItens[0].sessaoExercicio.id, alvos);
      setFormError(t('sessao.errors.registrarSeries'));
      return 'falhou';
    }
    if (registroIncompleto) onRegistroIncompleto?.(grupoItens[0].sessaoExercicio.id, null);
    // Re-prefila o Degrau 2 de cada exercício que o usou — mesmo comportamento
    // de ExercicioDetalheScreen (achado #8): carga vazia, reps/descanso do template.
    grupoItens.forEach((item, i) => {
      if (!precisaDegrauPrescrito(item.sessaoExercicio.metodo)) return;
      updateArr<string>(setDegrau2CargaTexts, i, '');
      updateArr<string>(setDegrau2RepsTexts, i, String(item.sessaoExercicio.execucoesRecomendadas ?? 8));
      updateArr<string>(setDegrau2DescansoTexts, i, item.sessaoExercicio.metodo === 'rest_pause' ? '15' : '');
      updateArr<string | null>(setDegrau2Errors, i, null);
    });
    if (descanso != null) startTimer(descanso);
    setObs('');
    return 'gravou';
  };
  const handleAdd = () => gravacao.gravar(registrarConjunto);

  const validSeriesPerExercicio = grupoItens.map((item) =>
    item.series
  );
  const seriesCount = Math.max(...validSeriesPerExercicio.map((s) => s.length), 0);
  const recSeriesCount = grupoItens[0]?.sessaoExercicio.seriesRecomendadas ?? 0;
  const minValidCount = grupoItens.length > 0
    ? Math.min(...validSeriesPerExercicio.map((s) => s.length))
    : 0;

  const allRealizado = grupoItens.every((i) => i.sessaoExercicio.realizado);

  const handleDeleteSet = async (setIdx: number) => {
    const serieIds = validSeriesPerExercicio
      .map((series) => series[setIdx]?.id)
      .filter((id): id is string => id != null);
    setDeletingSetIndexes((prev) => new Set(prev).add(setIdx));
    try {
      await onDeleteSeries(serieIds);
    } finally {
      setDeletingSetIndexes((prev) => { const next = new Set(prev); next.delete(setIdx); return next; });
    }
  };

  /** As séries que faltam levariam a carga do campo: sem uma que valha, nada é gravado. */
  const cargaImpedeConcluir = () => recusarCargaInvalida(grupoItens.flatMap(({ sessaoExercicio: se, series }, i) =>
    (!se.realizado && series.length < (se.seriesRecomendadas ?? 0) ? [i] : [])));

  // Auto-completa as series faltando (com os valores atuais do formulario) e marca o grupo como concluido.
  const concluirComAutoFill = async (): Promise<ResultadoGravacao> => {
    if (cargaImpedeConcluir()) return 'falhou';
    setFormError(null);
    const allInputs = grupoItens.flatMap((item, i) => {
      if (item.sessaoExercicio.realizado) return [];
      const validCount = item.series.length;
      const recomendadas = item.sessaoExercicio.seriesRecomendadas ?? 0;
      const missing = Math.max(0, recomendadas - validCount);
      const cargaNum = cargaDoFormulario(i);
      const repsNum = repsModes[i] === 'carousel'
        ? repsIndexes[i] + 1
        : parseInt(repsTexts[i], 10);
      const cargaFinal = Number.isFinite(cargaNum) && cargaNum >= 0 ? cargaNum : (item.sessaoExercicio.cargaPadrao ?? 0);
      const repsFinal = Number.isInteger(repsNum) && repsNum >= 1 ? repsNum : (item.sessaoExercicio.execucoesRecomendadas ?? 1);
      return Array.from({ length: missing }, () => ({
        sessaoExercicioId: item.sessaoExercicio.id,
        cargaKg: cargaFinal,
        repeticoes: repsFinal,
        observacao: '',
      }));
    });
    if (allInputs.length > 0 && (await onRegistrarSeriesEmLote(allInputs)) === false) {
      setFormError(t('sessao.errors.registrarSeries'));
      return 'falhou';
    }
    return marcarGrupoComoFeito();
  };
  const marcarGrupoComoFeito = async (): Promise<ResultadoGravacao> => {
    const toToggle = grupoItens.filter((i) => !i.sessaoExercicio.realizado).map((i) => i.sessaoExercicio.id);
    return toToggle.length > 0 && (await onToggleRealizadoGrupo(toToggle)) === false ? 'falhou' : 'concluiu';
  };
  const retomarGrupo = async (): Promise<ResultadoGravacao> =>
    ((await onToggleRealizadoGrupo(grupoItens.map((i) => i.sessaoExercicio.id))) === false ? 'falhou' : 'gravou');
  const confirmacaoConcluir = useConfirmacaoUnica(async () => { await gravacao.gravar(concluirComAutoFill); });
  const handleConcluirComAutoFill = () => {
    if (!gravacao.emCurso() && !cargaImpedeConcluir()) confirmacaoConcluir.abrir();
  };
  /** Como em ExercicioDetalheScreen: espera a gravação em curso e, se ela falhar, fica aqui com o erro à vista. */
  const seguirAdiante = gravacao.aoTerminar(async (resultado) => {
    if (resultado === 'falhou') return;
    if (resultado !== 'concluiu' && ((await gravacao.gravar(marcarGrupoComoFeito)) !== 'concluiu' || !gravacao.naTela())) return;
    if (isLastExercicio) await onFinalizarSessao();
    else onProximoExercicio();
  });

  const rotuloDaCarga = (se: SessaoExercicioPrimitives) =>
    t(aceitaCargaOpcional(se) ? 'sessao.common.cargaOpcionalLabel' : 'sessao.common.cargaKgLabel');
  const label = grupoLabel(grupoItens.length, locale);
  const isCustomDescanso = descanso !== null && !DESCANSO_PRESETS.some((p) => p.value === descanso);

  const formatKgItem = useCallback((idx: number) => formatNumber(KG_VALUES[idx], locale), [locale]);
  const formatRepsItem = useCallback((idx: number) => String(idx + 1), []);

  return (
    <KeyboardAvoidingView style={styles.flex1} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={() => {
          if (timer) setTimerMinimized(true);
        }}
      >
        {/* Header */}
        <View style={styles.header}>
          <Pressable onPress={onBack} style={({ pressed }) => [styles.backBtn, pressed ? { opacity: 0.6 } : null]}>
            <Text style={styles.backBtnText}>←</Text>
          </Pressable>
          <View style={[styles.labelBadge, { backgroundColor: grupoColor }]}>
            <Text style={styles.labelBadgeText}>{label}</Text>
          </View>
          <View style={styles.exerciciosHeader}>
            {grupoItens.map((item, i) => (
              <Text key={item.sessaoExercicio.id} style={styles.headerExercicioNome}>
                {i > 0 ? '+ ' : ''}{exerciseNameLabel(item.sessaoExercicio.nomeSnapshot)}
              </Text>
            ))}
          </View>
        </View>

        {/* Series progress */}
        {recSeriesCount > 0 ? (() => {
          const total = recSeriesCount;
          const filled = minValidCount;
          const allDone = filled >= total;
          const dotCount = Math.min(total, 12);
          return (
            <View style={styles.seriesProgressRow}>
              <View style={styles.seriesProgressDots}>
                {Array.from({ length: dotCount }).map((_, i) => (
                  <View
                    key={i}
                    style={[
                      styles.seriesProgressDot,
                      i < filled
                        ? (allDone ? styles.seriesProgressDotDone : styles.seriesProgressDotFilled)
                        : styles.seriesProgressDotEmpty,
                    ]}
                  />
                ))}
              </View>
              <Text style={[styles.seriesProgressLabel, allDone ? styles.seriesProgressLabelDone : null]}>
                {t('sessao.grupo.progressLabel', { filled, total, label })}
              </Text>
            </View>
          );
        })() : null}

        {/* Registration form — only while active */}
        {!allRealizado ? (
          <View style={styles.formCard}>
            {grupoItens.map((item, i) => (
              <View key={item.sessaoExercicio.id} style={[styles.exercicioBlock, i > 0 ? styles.exercicioBlockSeparator : null]}>
                <View style={styles.exercicioBlockHeader}>
                  <View style={styles.exercicioBlockMeta}>
                    <Text style={styles.exercicioNome}>{exerciseNameLabel(item.sessaoExercicio.nomeSnapshot)}</Text>
                    <View style={styles.exercicioMetaRow}>
                      <Text style={styles.exercicioMuscle} numberOfLines={1}>{muscleGroupLabel(item.sessaoExercicio.grupoMuscularSnapshot, locale)}</Text>
                    </View>
                  </View>
                  {!item.sessaoExercicio.realizado ? (
                    <Pressable
                      onPress={() => { void onAbrirSubstituicao(item.sessaoExercicio.id); }}
                      style={({ pressed }) => [styles.substituirBtn, pressed ? { opacity: 0.7 } : null]}
                    >
                      <Text style={styles.substituirBtnText}>{t('sessao.common.trocarExercicio')}</Text>
                    </Pressable>
                  ) : null}
                </View>

                {sugestoes[item.sessaoExercicio.id] ? (() => {
                  const sug = sugestoes[item.sessaoExercicio.id]!;
                  const ref = item.sessaoExercicio.cargaPadrao;
                  const delta = ref != null ? sug.cargaSugerida - ref : null;
                  const sugLabel = delta != null
                    ? (delta !== 0 ? `${delta > 0 ? '+' : ''}${formatNumber(delta, locale)} kg` : `${formatNumber(sug.cargaSugerida, locale)} kg`)
                    : `${formatNumber(sug.cargaSugerida, locale)} kg`;
                  return (
                    <Pressable
                      onPress={() => {
                        updateArr(setCargaTexts, i, String(sug.cargaSugerida));
                        setMode(setCargaModes, i, 'text');
                      }}
                      style={({ pressed }) => [styles.sugestaoChip, pressed ? { opacity: 0.75 } : null]}
                    >
                      <Text style={styles.sugestaoText}>↑ {sugLabel} — {sug.motivo}</Text>
                    </Pressable>
                  );
                })() : null}

                <View style={styles.pickersRow}>
                  {/* Carga */}
                  {cargaModes[i] === 'carousel' ? (
                    <View style={styles.pickerCol}>
                      <View style={styles.pickerLabelRow}>
                        <Text style={[styles.pickerLabel, styles.cargaLabel]}>{rotuloDaCarga(item.sessaoExercicio)}</Text>
                        <Pressable onPress={() => switchCargaToText(i)}>
                          <Text style={styles.modeToggleText}>{t('sessao.common.digitar')}</Text>
                        </Pressable>
                      </View>
                      <PickerCarousel
                        count={KG_VALUES.length}
                        selectedIndex={cargaIndexes[i]}
                        onChangeIndex={(idx) => updateArr(setCargaIndexes, i, idx)}
                        formatItem={formatKgItem}
                      />
                    </View>
                  ) : (
                    <View style={styles.pickerCol}>
                      <View style={styles.pickerLabelRow}>
                        <Text style={[styles.pickerLabel, styles.cargaLabel]}>{rotuloDaCarga(item.sessaoExercicio)}</Text>
                        <Pressable onPress={() => switchCargaToCarousel(i)}>
                          <Text style={styles.modeToggleText}>{t('sessao.common.rolar')}</Text>
                        </Pressable>
                      </View>
                      <TextInput
                        accessibilityLabel={rotuloDaCarga(item.sessaoExercicio)}
                        style={[styles.cargaInput, cargaInvalidaIdx === i ? styles.cargaInputComErro : null]}
                        value={cargaTexts[i]}
                        onChangeText={(text) => { setCargaInvalidaIdx(null); updateArr(setCargaTexts, i, semZeroAEsquerda(text, cargaTexts[i])); }}
                        selectTextOnFocus
                        keyboardType="decimal-pad"
                        placeholder="0"
                        placeholderTextColor={c.inputPlaceholder}
                        textAlign="center"
                        editable={!isSubmitting}
                      />
                      <View style={styles.adjustRow}>
                        {([-5, -2.5, 2.5, 5] as const).map((delta) => (
                          <Pressable
                            key={delta}
                            onPress={() => adjustCarga(i, delta)}
                            disabled={isSubmitting}
                            style={({ pressed }) => [styles.adjustBtn, pressed ? { opacity: 0.6 } : null]}
                          >
                            <Text style={styles.adjustBtnText}>{`${delta > 0 ? '+' : ''}${formatNumber(delta, locale)}`}</Text>
                          </Pressable>
                        ))}
                      </View>
                    </View>
                  )}

                  {/* Reps */}
                  {repsModes[i] === 'carousel' ? (
                    <View style={styles.pickerCol}>
                      <View style={styles.pickerLabelRow}>
                        <Text style={styles.pickerLabel}>{t('sessao.common.repsLabel')}</Text>
                        <Pressable onPress={() => switchRepsToText(i)}>
                          <Text style={styles.modeToggleText}>{t('sessao.common.digitar')}</Text>
                        </Pressable>
                      </View>
                      <PickerCarousel
                        count={30}
                        selectedIndex={repsIndexes[i]}
                        onChangeIndex={(idx) => updateArr(setRepsIndexes, i, idx)}
                        formatItem={formatRepsItem}
                      />
                    </View>
                  ) : (
                    <View style={styles.pickerCol}>
                      <View style={styles.pickerLabelRow}>
                        <Text style={styles.pickerLabel}>{t('sessao.common.repsLabel')}</Text>
                        <Pressable onPress={() => switchRepsToCarousel(i)}>
                          <Text style={styles.modeToggleText}>{t('sessao.common.rolar')}</Text>
                        </Pressable>
                      </View>
                      <TextInput
                        style={styles.cargaInput}
                        value={repsTexts[i]}
                        onChangeText={(text) => updateArr(setRepsTexts, i, semZeroAEsquerda(text, repsTexts[i]))}
                        selectTextOnFocus
                        keyboardType="number-pad"
                        placeholder="0"
                        placeholderTextColor={c.inputPlaceholder}
                        textAlign="center"
                        editable={!isSubmitting}
                        autoFocus={pediuDigitar}
                      />
                    </View>
                  )}
                </View>

                {aceitaCargaOpcional(item.sessaoExercicio) ? (
                  <NotasDaCargaOpcional
                    erro={cargaInvalidaIdx === i ? t('sessao.detalhe.cargaInvalida') : null}
                    avisarPersonal={sessaoDeFicha}
                  />
                ) : null}

                {/* Per-exercise technique selector */}
                <MetodoSelector
                  metodo={item.sessaoExercicio.metodo}
                  locale={locale}
                  onChange={(novoMetodo) => { void onAtualizarMetodo(item.sessaoExercicio.id, novoMetodo); }}
                />

                {/* Degrau 2 prescrito — convite, nao obrigacao */}
                {precisaDegrauPrescrito(item.sessaoExercicio.metodo) ? (
                  <DegrauForm
                    titulo={t('sessao.degrau.prescrito')}
                    showDescanso={mostraDescanso(item.sessaoExercicio.metodo)}
                    form={{
                      cargaText: degrau2CargaTexts[i] ?? '',
                      repsText: degrau2RepsTexts[i] ?? '',
                      descansoText: degrau2DescansoTexts[i] ?? '',
                      error: degrau2Errors[i] ?? null,
                      setCargaText: (v) => updateArr(setDegrau2CargaTexts, i, v),
                      setRepsText: (v) => updateArr(setDegrau2RepsTexts, i, v),
                      setDescansoText: (v) => updateArr(setDegrau2DescansoTexts, i, v),
                    }}
                  />
                ) : null}
              </View>
            ))}

            {/* Shared rest */}
            <View style={styles.descansoSection}>
              <Text style={styles.pickerLabel}>{t('sessao.common.descanso')}</Text>
              <View style={styles.chipsRow}>
                {DESCANSO_PRESETS.map((preset) => {
                  const active = descanso === preset.value && !isCustomDescanso;
                  return (
                    <Pressable
                      key={String(preset.value)}
                      onPress={() => escolherDescanso(preset.value)}
                      style={[styles.chip, active ? styles.chipActive : null]}
                    >
                      <Text style={[styles.chipText, active ? styles.chipTextActive : null]}>{preset.value === null ? t('sessao.detalhe.descansoOff') : preset.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Shared observation */}
            <TextInput
              style={styles.obsInput}
              placeholder={t('sessao.common.observacaoPlaceholder')}
              placeholderTextColor={c.inputPlaceholder}
              value={obs}
              onChangeText={setObs}
              editable={!isSubmitting}
            />

            {formError ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.formError}>{formError}</Text> : null}
            {indicesDaRetomada.length > 0 && indicesDaRetomada.length < grupoItens.length && !isSubmitting ? (
              <Text accessibilityLiveRegion="polite" style={styles.retomada}>
                {t('sessao.biset.retomada', { nomes: indicesDaRetomada.map((i) => exerciseNameLabel(grupoItens[i].sessaoExercicio.nomeSnapshot)).join(' + ') })}
              </Text>
            ) : null}

            <Pressable
              onPress={() => { void handleAdd(); }}
              disabled={isSubmitting}
              style={({ pressed }) => [
                styles.addBtn,
                pressed && !isSubmitting ? { opacity: 0.85 } : null,
                isSubmitting ? styles.addBtnDisabled : null,
              ]}
            >
              <Text style={styles.addBtnText}>
                {isSubmitting && !gravacao.saindo ? t('sessao.common.registrando') : t('sessao.biset.registrarBtn', { label: label.toLowerCase() })}
              </Text>
            </Pressable>

            <Pressable
              onPress={handleConcluirComAutoFill}
              disabled={isSubmitting}
              style={({ pressed }) => [styles.concluirBtn, pressed ? { opacity: 0.75 } : null, isSubmitting ? styles.addBtnDisabled : null]}
            >
              <Text style={styles.concluirBtnText}>{t('sessao.common.concluirExercicioBtn')}</Text>
            </Pressable>

            {/* Afasta "Finalizar sessão" do "Concluir exercício", como na tela de um exercício (#165) */}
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
        ) : (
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
              onPress={() => { void gravacao.gravar(retomarGrupo); }}
              disabled={isSubmitting}
              accessibilityRole="button"
              style={({ pressed }) => [styles.navegacaoBtn, styles.retomarBtn, pressed ? { opacity: 0.7 } : null, isSubmitting ? { opacity: 0.4 } : null]}
            >
              <Text style={[styles.navegacaoBtnText, styles.retomarBtnText]}>{t('sessao.common.retomarExercicio')}</Text>
            </Pressable>
          </View>
        )}

        {/* Paired series list */}
        {seriesCount > 0 ? (
          <View style={styles.seriesCard}>
            <Text style={styles.seriesTitle}>{t('sessao.biset.setsRegistrados')}</Text>
            <View style={styles.seriesList}>
              {Array.from({ length: seriesCount }).map((_, setIdx) => {
                const isDeleting = deletingSetIndexes.has(setIdx);
                return (
                  <View key={setIdx} style={styles.setRow}>
                    <Text style={styles.setNumber}>S{setIdx + 1}</Text>
                    <View style={styles.setExercicios}>
                      {grupoItens.map((item, exIdx) => {
                        const serie = validSeriesPerExercicio[exIdx][setIdx];
                        if (!serie) return null;
                        const isDegrauAberto = degrauAberto?.exIdx === exIdx && degrauAberto?.setIdx === setIdx;
                        return (
                          <View key={item.sessaoExercicio.id}>
                            <View style={styles.setLine}>
                              <Text style={styles.setExercicioNome}>{exerciseNameLabel(item.sessaoExercicio.nomeSnapshot)}</Text>
                              <Text style={styles.setMetric}>{formatSerieMetric(serie, serie.cargaKg == null ? 'reps_only' : 'reps_load', locale)}</Text>
                              {[...(serie.segmentos ?? [])].sort((a, b) => a.ordem - b.ordem).map((segmento, idx) => (
                                <DegrauChip
                                  key={segmento.id}
                                  segmento={segmento}
                                  ordemExibicao={idx + 2}
                                  realizado={allRealizado}
                                  locale={locale}
                                  onRemoverSegmento={(id) => { void onRemoverSegmento(id); }}
                                />
                              ))}
                              {!allRealizado ? (
                                <Pressable
                                  onPress={() => { degrauInline.reset(); setDegrauAberto(isDegrauAberto ? null : { exIdx, setIdx }); }}
                                  accessibilityRole="button"
                                  accessibilityLabel={t('sessao.degrau.adicionar')}
                                  style={({ pressed }) => [styles.addDegrauBtn, pressed ? { opacity: 0.6 } : null]}
                                >
                                  <Text style={styles.addDegrauBtnText}>{t('sessao.degrau.adicionar')}</Text>
                                </Pressable>
                              ) : null}
                            </View>
                            {isDegrauAberto ? (
                              <DegrauForm
                                titulo={t('sessao.degrau.titulo', { n: (serie.segmentos?.length ?? 0) + 2 })}
                                form={degrauInline}
                                showDescanso={false}
                                salvando={degrauNovo.enviando}
                                onConfirm={() => {
                                  const input = degrauInline.toInput();
                                  if (!input) return;
                                  void degrauNovo.enviar(async () => {
                                    // Fecha só o form desta série: a gravação pode terminar depois de a pessoa abrir o de outra.
                                    if (await onRegistrarSegmento({ serieId: serie.id, ...input })) {
                                      setDegrauAberto((atual) => (atual?.exIdx === exIdx && atual.setIdx === setIdx ? null : atual));
                                    }
                                  });
                                }}
                                onCancel={() => setDegrauAberto(null)}
                              />
                            ) : null}
                          </View>
                        );
                      })}
                    </View>
                    {!allRealizado ? (
                      <Pressable
                        disabled={isDeleting}
                        accessibilityRole="button"
                        accessibilityLabel={t('sessao.a11y.removerSerie', { n: setIdx + 1 })}
                        onPress={() => { void handleDeleteSet(setIdx); }}
                        style={({ pressed }) => [styles.deleteBtn, (pressed || isDeleting) ? { opacity: 0.4 } : null]}
                      >
                        <Text style={styles.deleteBtnText}>✕</Text>
                      </Pressable>
                    ) : null}
                  </View>
                );
              })}
            </View>
          </View>
        ) : null}
      </ScrollView>

      <ConfirmDialog
        visible={confirmacaoConcluir.visivel}
        title={t('sessao.grupo.concluirTitle', { label })}
        message={t('sessao.biset.autoFillMessage')}
        confirmLabel={t('sessao.common.concluir')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => { void confirmacaoConcluir.confirmar(); }}
        onCancel={confirmacaoConcluir.cancelar}
      />

      {timer ? (
        <RestTimerBanner
          nome={label}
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

    header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    backBtn: { padding: 6 },
    backBtnText: { color: c.accentInk, fontSize: 20, fontWeight: '700', lineHeight: 22 },
    labelBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, flexShrink: 0 },
    labelBadgeText: { color: '#fff', fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 },
    exerciciosHeader: { flex: 1, gap: 2 },
    headerExercicioNome: { color: c.textPrimary, fontSize: 13, fontWeight: '700' },

    seriesProgressRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    seriesProgressDots: { flexDirection: 'row', gap: 5, flexWrap: 'wrap' },
    seriesProgressDot: { width: 12, height: 12, borderRadius: 6 },
    seriesProgressDotFilled: { backgroundColor: c.accent },
    seriesProgressDotDone: { backgroundColor: c.success },
    seriesProgressDotEmpty: { backgroundColor: c.cardBorder },
    seriesProgressLabel: { color: c.textSecondary, fontSize: 13, fontWeight: '700' },
    seriesProgressLabelDone: { color: c.success },

    formCard: { backgroundColor: c.card, borderRadius: 20, padding: 16, gap: 12, borderWidth: 1, borderColor: c.cardBorder },
    exercicioBlock: { gap: 8 },
    exercicioBlockSeparator: { paddingTop: 12, borderTopWidth: 1, borderTopColor: c.cardBorder },
    exercicioBlockHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    exercicioBlockMeta: { flex: 1, gap: 2 },
    exercicioNome: { color: c.textPrimary, fontSize: 15, fontWeight: '800' },
    exercicioMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
    exercicioMuscle: { color: c.textSecondary, fontSize: 11 },
    tecnicaBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5 },
    tecnicaBadgeText: { color: '#fff', fontSize: 9, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4 },
    substituirBtn: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8, backgroundColor: c.accentLight, borderWidth: 1, borderColor: c.accent, flexShrink: 0 },
    substituirBtnText: { color: c.accentInk, fontSize: 11, fontWeight: '700' },
    tecnicaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    tecnicaChip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 20, backgroundColor: c.card, borderWidth: 1, borderColor: c.cardBorder },
    tecnicaChipNormal: { backgroundColor: c.accent, borderColor: c.accent },
    tecnicaChipText: { color: c.textSecondary, fontSize: 13, fontWeight: '600' },
    tecnicaChipTextActive: { color: '#fff', fontWeight: '700' },
    sugestaoChip: { backgroundColor: c.accentLight, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5, borderWidth: 1, borderColor: c.accent, alignSelf: 'flex-start' },
    sugestaoText: { color: c.accentInk, fontSize: 12, fontWeight: '700' },

    pickersRow: { flexDirection: 'row', gap: 12 },
    pickerCol: { flex: 1, gap: 6 },
    pickerLabelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 20 },
    pickerLabel: { color: c.textSecondary, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
    cargaLabel: { flexShrink: 1 },
    modeToggleText: { color: c.accentInk, fontSize: 12, fontWeight: '700' },
    cargaInput: { height: 64, borderRadius: 14, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.inputBg, color: c.inputText, fontSize: 26, fontWeight: '700' },
    cargaInputComErro: { borderColor: c.error },
    adjustRow: { flexDirection: 'row', gap: 4 },
    adjustBtn: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center', backgroundColor: c.cardAlt, borderWidth: 1, borderColor: c.cardBorder },
    adjustBtnText: { color: c.textPrimary, fontSize: 12, fontWeight: '700' },

    descansoSection: { gap: 6 },
    chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    chip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20, backgroundColor: c.card, borderWidth: 1, borderColor: c.cardBorder },
    chipActive: { backgroundColor: c.accent, borderColor: c.accent },
    chipText: { color: c.textSecondary, fontSize: 12, fontWeight: '600' },
    chipTextActive: { color: c.accentText, fontWeight: '700' },

    obsInput: { height: 36, borderRadius: 12, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.inputBg, paddingHorizontal: 12, color: c.inputText, fontSize: 14 },
    formError: { color: c.error, fontSize: 13 },
    retomada: { color: c.textPrimary, fontSize: 13 },
    addBtn: { backgroundColor: c.hero, borderRadius: 14, paddingVertical: 11, alignItems: 'center' },
    addBtnDisabled: { opacity: 0.6 },
    addBtnText: { color: c.heroText, fontSize: 15, fontWeight: '800' },
    concluirBtn: { borderRadius: 14, paddingVertical: 10, alignItems: 'center', borderWidth: 1.5, borderColor: c.success },
    concluirBtnText: { color: c.success, fontSize: 14, fontWeight: '700' },
    separadorNavegacao: { height: 1, backgroundColor: c.cardBorder, marginVertical: 12 },
    navegacaoBtn: { borderRadius: 14, paddingVertical: 11, alignItems: 'center' },
    navegacaoBtnProximo: { backgroundColor: c.cardAlt, borderWidth: 1.5, borderColor: c.accent },
    navegacaoBtnFinalizar: { backgroundColor: c.accent },
    navegacaoBtnText: { fontSize: 15, fontWeight: '800' },
    navegacaoBtnTextProximo: { color: c.accentInk },
    retomarBtn: { marginTop: 10, backgroundColor: c.card, borderWidth: 1, borderColor: c.cardBorder },
    retomarBtnText: { color: c.textSecondary },
    navegacaoBtnTextFinalizar: { color: c.accentText },

    seriesCard: { backgroundColor: c.card, borderRadius: 20, padding: 16, gap: 12, borderWidth: 1, borderColor: c.cardBorder },
    seriesTitle: { color: c.textPrimary, fontSize: 14, fontWeight: '700' },
    seriesList: { gap: 8 },
    setRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: c.cardAlt, borderRadius: 10, padding: 10 },
    setNumber: { color: c.textSecondary, fontSize: 11, fontWeight: '800', textTransform: 'uppercase', width: 24, textAlign: 'center' },
    setExercicios: { flex: 1, gap: 3 },
    setLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 2 },
    // Linha própria: só a primeira palavra não distinguia "Elevação lateral" de "Elevação frontal".
    setExercicioNome: { color: c.textPrimary, fontSize: 13, fontWeight: '700', width: '100%' },
    setMetric: { color: c.textPrimary, fontSize: 13, fontVariant: ['tabular-nums'] },
    addDegrauBtn: { paddingHorizontal: 6, paddingVertical: 2 },
    addDegrauBtnText: { color: c.accentInk, fontSize: 11, fontWeight: '700' },
    deleteBtn: { padding: 4 },
    deleteBtnText: { color: c.error, fontSize: 15, fontWeight: '700' },
    flex1: { flex: 1 },
  });
}
