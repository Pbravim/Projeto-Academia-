import { Image } from 'expo-image';
import { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { sessaoVeioDaFicha } from '../../../application/prescricoes/sessaoPrescritaNaSessaoNormal';
import type { SessaoExercicioComSeries } from '../../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import type { RegistrarSerieInput } from '../../../application/sessoes/use-cases/RegistrarSerieUseCase';
import { ExerciseMediaViewer } from '../../exercises/components/ExerciseMediaViewer';
import { metadataLabel } from '../../exercises/exerciseMetadataLabels';
import { exerciseNameLabel } from '../../exercises/exerciseNameLabel';
import { muscleGroupLabel } from '../../exercises/muscleGroupLabel';
import { ConfirmDialog } from '../../shared/components/ConfirmDialog';
import { resolveThumbSource, resolveThumbSourceOrPlaceholder } from '../../shared/exerciseMedia';
import { useLocale, useT } from '../../shared/i18n';
import { type AppLocale,translate } from '../../shared/i18n/core';
import { formatTime } from '../../shared/i18n/formatters';
import { METODO_CONFIG, metodoLabel } from '../../shared/metodoPresentation';
import { useTheme } from '../../shared/theme';
import { useFecharComVoltar } from '../../shared/voltar';
import { AddExercicioSection } from '../components/AddExercicioSection';
import { AvisoGravacaoFalhou } from '../components/AvisoGravacaoFalhou';
import { AvisoSemPrescricao } from '../components/AvisoSemPrescricao';
import { AvisoSeriesApagadas } from '../components/AvisoSeriesApagadas';
import { ExercicioCard } from '../components/ExercicioCard';
import { SessaoAndamentoResumo } from '../components/SessaoAndamentoResumo';
import { SubstituirExercicioModal } from '../components/SubstituirExercicioModal';
import type { GravacoesEmCurso } from '../hooks/useGravacaoUnica';
import type { SessaoAtivaControllerState } from '../hooks/useSessaoAtivaController';

import { BiSetDetalheScreen } from './BiSetDetalheScreen';
import { ExercicioDetalheScreen } from './ExercicioDetalheScreen';

function grupoLabelFor(metodo: string, count: number, locale: AppLocale): string {
  if (count === 2) return translate(locale, 'sessao.grupo.biSet');
  if (count === 3) return translate(locale, 'sessao.grupo.triSet');
  if (count > 3) return translate(locale, 'sessao.grupo.circuito');
  return metodo in METODO_CONFIG ? metodoLabel(metodo as keyof typeof METODO_CONFIG, locale) : metodo;
}

function grupoColorFor(metodo: string, count: number): string {
  if (count === 2) return '#16a34a';
  if (count === 3) return '#ea580c';
  if (count > 3) return '#0891b2';
  return METODO_CONFIG[metodo as keyof typeof METODO_CONFIG]?.color ?? '#666';
}

interface Grupo {
  grupoId: string | null;
  metodo: string;
  itens: SessaoExercicioComSeries[];
}

function agruparExercicios(exercicios: SessaoExercicioComSeries[]): Grupo[] {
  const grupos: Grupo[] = [];
  const grupoMap = new Map<string, Grupo>();

  for (const item of exercicios) {
    const { grupoId, metodo } = item.sessaoExercicio;
    if (!grupoId) {
      grupos.push({ grupoId: null, metodo: 'normal', itens: [item] });
    } else if (grupoMap.has(grupoId)) {
      grupoMap.get(grupoId)!.itens.push(item);
    } else {
      const grupo: Grupo = { grupoId, metodo: metodo ?? 'normal', itens: [item] };
      grupoMap.set(grupoId, grupo);
      grupos.push(grupo);
    }
  }
  return grupos;
}

export function SessaoAtivaScreen({
  detalhe,
  sugestoes,
  availableExercises,
  exerciciosCarregando,
  showAddExercise,
  errorMessage,
  erroId,
  erroNoFormulario = false,
  isFinalizing,
  isCanceling,
  temSerieValida,
  candidatosSubstituicao,
  sessaoExercicioSubstituindo,
  onRegistrarSerie,
  onRegistrarSeriesEmLote,
  onDeleteSerie,
  onUpdateSerie,
  onToggleRealizado,
  onToggleRealizadoGrupo,
  onDeleteSeries,
  exclusoesPendentes,
  onDesfazerExclusao,
  onAddExercicio,
  onToggleShowAddExercise,
  onFinalizar,
  onCancelar,
  onAbrirSubstituicao,
  onConfirmarSubstituicao,
  onFecharSubstituicao,
  onAtualizarMetodo,
  onRegistrarSegmento,
  onRemoverSegmento,
}: SessaoAtivaControllerState) {
  const c = useTheme();
  const locale = useLocale();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);

  const [selectedExercicioId, setSelectedExercicioId] = useState<string | null>(null);
  /** Muda a cada abertura de tela: diz se a tela que mandou gravar ainda é a que a pessoa vê. */
  const visitaRef = useRef(0);
  const [erroDispensado, setErroDispensado] = useState<number | undefined>(undefined);
  const irPara = (id: string | null) => {
    visitaRef.current += 1;
    // O erro de um exercício não aparece no seguinte.
    if (id !== null) setErroDispensado(erroId);
    setSelectedExercicioId(id);
  };
  /** Exercícios cuja gravação falhou depois que a pessoa saiu da tela deles. */
  const [falhaForaDaTela, setFalhaForaDaTela] = useState<string[] | null>(null);
  const avisandoFalha = async <T,>(inputs: RegistrarSerieInput[], gravar: () => Promise<T>): Promise<T> => {
    const visita = visitaRef.current;
    const ids = [...new Set(inputs.map((i) => i.sessaoExercicioId))];
    const resultado = await gravar();
    if (resultado === false || (typeof resultado === 'object' && resultado !== null)) {
      if (visita !== visitaRef.current) setFalhaForaDaTela((antes) => [...new Set([...(antes ?? []), ...ids])]);
    } else {
      setFalhaForaDaTela((antes) => {
        const restam = antes?.filter((id) => !ids.includes(id)) ?? [];
        return restam.length > 0 ? restam : null;
      });
    }
    return resultado;
  };
  const registrarSerie = (input: RegistrarSerieInput) => avisandoFalha([input], () => onRegistrarSerie(input));
  const registrarLote = (inputs: RegistrarSerieInput[]) => avisandoFalha(inputs, () => onRegistrarSeriesEmLote(inputs));
  const [mediaViewerItem, setMediaViewerItem] = useState<{ nome: string; mediaLocal: string | null } | null>(null);
  const [confirmCancelarVisible, setConfirmCancelarVisible] = useState(false);
  /** As gravações em curso de cada exercício, que continuam quando a pessoa sai da tela dele. */
  const [gravacoes] = useState<GravacoesEmCurso>(() => new Map());
  const finalizandoRef = useRef(false);
  const [esperandoGravacao, setEsperandoGravacao] = useState(false);
  /** Só finaliza depois do que ainda está gravando, e não finaliza se algo falhou ou se a pessoa foi para outra tela. */
  const finalizar = async () => {
    if (finalizandoRef.current) return;
    finalizandoRef.current = true;
    const visita = visitaRef.current;
    try {
      if (gravacoes.size > 0) {
        setEsperandoGravacao(true);
        const resultados = await Promise.allSettled(gravacoes.values());
        if (visita !== visitaRef.current || resultados.some((r) => r.status === 'rejected' || r.value === 'falhou')) return;
      }
      await onFinalizar();
    } finally {
      finalizandoRef.current = false;
      setEsperandoGravacao(false);
    }
  };
  const finalizando = isFinalizing || esperandoGravacao;
  // A série não guarda descanso e a tela do exercício desmonta ao voltar: a
  // escolha de cada exercício fica aqui enquanto a sessão está aberta.
  const [descansos, setDescansos] = useState<Record<string, number | null>>({});
  const onEscolherDescanso = (id: string, segundos: number | null) => setDescansos((antes) => ({ ...antes, [id]: segundos }));
  // Pelo mesmo motivo, o registro de bi-set que parou no meio: reabrir o grupo grava só o que faltou.
  const [registrosIncompletos, setRegistrosIncompletos] = useState<Record<string, Map<string, number> | null>>({});
  const onRegistroIncompleto = (id: string, alvos: Map<string, number> | null) => setRegistrosIncompletos((antes) => ({ ...antes, [id]: alvos }));
  useFecharComVoltar(showAddExercise && !selectedExercicioId, onToggleShowAddExercise);
  const handleCancelar = () => {
    setConfirmCancelarVisible(true);
  };

  if (!detalhe) {
    return (
      <View style={styles.loadingContainer}>
        <Text style={styles.loadingText}>{t('sessao.ativa.carregando')}</Text>
      </View>
    );
  }

  const erroAtual = errorMessage && (erroId === undefined || erroId !== erroDispensado) ? errorMessage : null;
  const comFalha = detalhe.exercicios.filter((e) => falhaForaDaTela?.includes(e.sessaoExercicio.id));
  const avisoDeFalha = (
    <AvisoGravacaoFalhou
      mensagens={[
        ...(comFalha.length > 0 ? [t('sessao.errors.seriesNaoGravadas', { nomes: comFalha.map((e) => exerciseNameLabel(e.sessaoExercicio.nomeSnapshot)).join(' + ') })] : []),
        // A lista mostra o erro no topo dela; no exercício, o de registrar série já está junto ao botão.
        ...(selectedExercicioId && erroAtual && !erroNoFormulario ? [erroAtual] : []),
      ]}
      onFechar={() => { setFalhaForaDaTela(null); setErroDispensado(erroId); }}
    />
  );

  if (selectedExercicioId) {
    const item = detalhe.exercicios.find((e) => e.sessaoExercicio.id === selectedExercicioId);
    if (item) {
      const exercicioIds = detalhe.exercicios.map((e) => e.sessaoExercicio.id);
      const currentIndex = exercicioIds.indexOf(selectedExercicioId);

      const sessaoDeFicha = sessaoVeioDaFicha(detalhe.exercicios.map((e) => e.sessaoExercicio));
      const grupoId = item.sessaoExercicio.grupoId;
      const grupoItens = grupoId
        ? detalhe.exercicios.filter((e) => e.sessaoExercicio.grupoId === grupoId)
        : null;
      const isInGrupo = grupoItens && grupoItens.length > 1;

      // For groups, "next" skips past all group members
      const effectiveLastIndex = isInGrupo
        ? grupoItens.reduce((max, gi) => Math.max(max, exercicioIds.indexOf(gi.sessaoExercicio.id)), currentIndex)
        : currentIndex;
      const isLastExercicio = effectiveLastIndex === exercicioIds.length - 1;
      const handleProximoExercicio = () => {
        const nextId = exercicioIds[effectiveLastIndex + 1];
        if (nextId) irPara(nextId);
      };

      if (isInGrupo) {
        const color = grupoColorFor(item.sessaoExercicio.metodo, grupoItens.length);
        const grupoIds = grupoItens.map((gi) => gi.sessaoExercicio.id);
        return (
          <>
            <BiSetDetalheScreen
              key={grupoId}
              grupoItens={grupoItens}
              descansoEscolhido={descansos[grupoIds[0]]}
              onEscolherDescanso={onEscolherDescanso}
              registroIncompleto={registrosIncompletos[grupoIds[0]]}
              onRegistroIncompleto={onRegistroIncompleto}
              gravacoes={gravacoes}
              grupoColor={color}
              sessaoDeFicha={sessaoDeFicha}
              sugestoes={sugestoes}
              isLastExercicio={isLastExercicio}
              canFinalizar={temSerieValida}
              onRegistrarSeriesEmLote={registrarLote}
              onDeleteSeries={onDeleteSeries}
              onToggleRealizadoGrupo={onToggleRealizadoGrupo}
              onAbrirSubstituicao={onAbrirSubstituicao}
              onAtualizarMetodo={onAtualizarMetodo}
              onRegistrarSegmento={onRegistrarSegmento}
              onRemoverSegmento={onRemoverSegmento}
              onProximoExercicio={handleProximoExercicio}
              onFinalizarSessao={finalizar}
              onBack={() => irPara(null)}
            />
            {avisoDeFalha}
            <AvisoSeriesApagadas exclusoes={exclusoesPendentes} exercicios={grupoItens} onDesfazer={onDesfazerExclusao} />
            <SubstituirExercicioModal
              visible={sessaoExercicioSubstituindo != null && grupoIds.includes(sessaoExercicioSubstituindo)}
              candidatos={candidatosSubstituicao}
              onConfirmar={(novoId, motivo) => {
                void onConfirmarSubstituicao(novoId, motivo);
                irPara(null);
              }}
              onFechar={onFecharSubstituicao}
            />
          </>
        );
      }

      return (
        <>
          <ExercicioDetalheScreen
            sessaoExercicio={item.sessaoExercicio}
            series={item.series}
            sessaoDeFicha={sessaoDeFicha}
            descansoEscolhido={descansos[selectedExercicioId]}
            onEscolherDescanso={onEscolherDescanso}
            gravacoes={gravacoes}
            sugestao={sugestoes[selectedExercicioId] ?? null}
            isLastExercicio={isLastExercicio}
            canFinalizar={temSerieValida}
            mediaOnline={item.mediaOnline}
            mediaLocal={item.mediaLocal}
            onRegistrarSerie={registrarSerie}
            onRegistrarSeriesEmLote={registrarLote}
            onDeleteSerie={onDeleteSerie}
            onUpdateSerie={onUpdateSerie}
            onToggleRealizado={onToggleRealizado}
            onAbrirSubstituicao={onAbrirSubstituicao}
            onAtualizarMetodo={onAtualizarMetodo}
            onRegistrarSegmento={onRegistrarSegmento}
            onRemoverSegmento={onRemoverSegmento}
            onProximoExercicio={handleProximoExercicio}
            onFinalizarSessao={finalizar}
            onBack={() => irPara(null)}
          >
            {avisoDeFalha}
            <AvisoSeriesApagadas exclusoes={exclusoesPendentes} exercicios={[item]} onDesfazer={onDesfazerExclusao} />
          </ExercicioDetalheScreen>
          <SubstituirExercicioModal
            visible={sessaoExercicioSubstituindo === selectedExercicioId}
            candidatos={candidatosSubstituicao}
            onConfirmar={(novoId, motivo) => {
              void onConfirmarSubstituicao(novoId, motivo);
              irPara(null);
            }}
            onFechar={onFecharSubstituicao}
          />
        </>
      );
    }
  }

  // O aviso acima já diz isto com o nome do exercício; qualquer outro erro continua aparecendo.
  const erroJaAvisado = falhaForaDaTela !== null && erroNoFormulario;
  const horaInicio = formatTime(detalhe.sessao.dataHoraInicio, locale);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>{t('sessao.ativa.emAndamento')}</Text>
        <Text style={styles.title}>{detalhe.sessao.treinoNomeSnapshot}</Text>
        <Text style={styles.description}>{t('sessao.ativa.inicio', { hora: horaInicio })}</Text>
        <SessaoAndamentoResumo
          dataHoraInicio={detalhe.sessao.dataHoraInicio}
          concluidos={detalhe.exercicios.filter((e) => e.sessaoExercicio.realizado).length}
          total={detalhe.exercicios.length}
          style={styles.description}
        />
      </View>

      {avisoDeFalha}
      {erroAtual && !erroJaAvisado ? <Text style={styles.errorMessage}>{erroAtual}</Text> : null}

      {agruparExercicios(detalhe.exercicios).map((grupo, gi) => {
        if (grupo.grupoId === null) {
          const item = grupo.itens[0];
          return (
            <ExercicioCard
              key={item.sessaoExercicio.id}
              sessaoExercicio={item.sessaoExercicio}
              series={item.series}
              mediaLocal={item.mediaLocal}
              onPress={() => irPara(item.sessaoExercicio.id)}
            />
          );
        }

        const color = grupoColorFor(grupo.metodo, grupo.itens.length);
        const label = grupoLabelFor(grupo.metodo, grupo.itens.length, locale);
        const allRealizado = grupo.itens.every((i) => i.sessaoExercicio.realizado);
        const recSeries = grupo.itens[0]?.sessaoExercicio.seriesRecomendadas ?? null;
        const minValidSeries = recSeries != null
          ? Math.min(...grupo.itens.map((i) => i.series.length))
          : null;
        const grupoAllDone = recSeries != null && minValidSeries != null && minValidSeries >= recSeries;

        return (
          <Pressable
            key={grupo.grupoId ?? gi}
            onPress={() => irPara(grupo.itens[0].sessaoExercicio.id)}
            style={({ pressed }) => [styles.grupoCard, { borderColor: color }, allRealizado ? styles.grupoCardRealizado : null, pressed ? { opacity: 0.8 } : null]}
          >
            {/* Colored header — label only */}
            <View style={[styles.grupoHeader, { backgroundColor: color }]}>
              <Text style={styles.grupoHeaderText}>{label}</Text>
            </View>

            {/* Exercise list | progress | checkbox | arrow — all vertically centered, mirroring ExercicioCard */}
            <View style={styles.grupoBody}>
              <View style={styles.grupoExercicios}>
                {grupo.itens.map((item, idx) => {
                  const grupoThumb = resolveThumbSource(item.mediaLocal, item.sessaoExercicio.exercicioId);
                  return (
                  <View key={item.sessaoExercicio.id}>
                    {idx > 0 ? <View style={styles.grupoItemDivider} /> : null}
                    <View style={styles.grupoItemRow}>
                      {grupoThumb ? (
                        <Pressable
                          hitSlop={4}
                          accessibilityRole="button"
                          accessibilityLabel={t('sessao.a11y.verMidia')}
                          onPress={(e) => { e.stopPropagation(); setMediaViewerItem({ nome: item.sessaoExercicio.nomeSnapshot, mediaLocal: item.mediaLocal ?? null }); }}
                        >
                          <Image source={grupoThumb} style={styles.grupoItemThumb} contentFit="cover" autoplay={false} />
                          <View style={styles.grupoItemThumbOverlay}>
                            <Text style={styles.grupoItemThumbIcon}>▶</Text>
                          </View>
                        </Pressable>
                      ) : (
                        <Image source={resolveThumbSourceOrPlaceholder(item.mediaLocal, item.sessaoExercicio.exercicioId)} style={styles.grupoItemThumb} contentFit="cover" autoplay={false} />
                      )}
                      <View style={styles.grupoItemInfo}>
                        <View style={styles.grupoItemNameRow}>
                          <Text style={styles.grupoItemNome}>{exerciseNameLabel(item.sessaoExercicio.nomeSnapshot)}</Text>
                          {item.sessaoExercicio.metodo !== 'normal' ? (
                            <View style={[styles.grupoItemTecnicaBadge, { backgroundColor: METODO_CONFIG[item.sessaoExercicio.metodo].color }]}>
                              <Text style={styles.grupoItemTecnicaBadgeText}>{metodoLabel(item.sessaoExercicio.metodo, locale)}</Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={styles.grupoItemMeta}>{muscleGroupLabel(item.sessaoExercicio.grupoMuscularSnapshot, locale)} · {metadataLabel('category', item.sessaoExercicio.categoriaSnapshot, locale)}</Text>
                        <AvisoSemPrescricao sessaoExercicio={item.sessaoExercicio} style={styles.grupoItemMeta} />
                      </View>
                    </View>
                  </View>
                  );
                })}
              </View>
              {recSeries != null && minValidSeries != null ? (
                <View style={styles.grupoProgressCol}>
                  <View style={styles.grupoProgressRow}>
                    {Array.from({ length: Math.min(recSeries, 8) }).map((_, i) => (
                      <View
                        key={i}
                        style={[styles.grupoDot, i < minValidSeries ? (grupoAllDone ? styles.grupoDotDone : styles.grupoDotFilled) : styles.grupoDotEmpty]}
                      />
                    ))}
                  </View>
                  <Text style={[styles.grupoProgressLabel, grupoAllDone ? styles.grupoProgressLabelDone : null]}>
                    {t('sessao.ativa.gruposProgressLabel', { filled: minValidSeries, total: recSeries })}
                  </Text>
                </View>
              ) : null}
              {allRealizado ? <Text style={styles.grupoFeitoBadge}>✓</Text> : null}
              <Text style={styles.grupoArrow}>›</Text>
            </View>
          </Pressable>
        );
      })}

      <ExerciseMediaViewer
        visible={mediaViewerItem !== null}
        exercicioNome={mediaViewerItem?.nome ?? ''}
        mediaOnline={null}
        mediaLocal={mediaViewerItem?.mediaLocal ?? null}
        onClose={() => setMediaViewerItem(null)}
      />

      <View style={styles.actionsCard}>
        <Pressable
          onPress={onToggleShowAddExercise}
          style={({ pressed }) => [styles.secondaryButton, pressed ? styles.secondaryButtonPressed : null]}
        >
          <Text style={styles.secondaryButtonText}>
            {showAddExercise ? t('common.cancel') : t('sessao.ativa.adicionarExercicio')}
          </Text>
        </Pressable>

        {showAddExercise ? (
          <AddExercicioSection
            availableExercises={availableExercises}
            carregando={exerciciosCarregando}
            onAdd={onAddExercicio}
          />
        ) : null}

        <Pressable
          onPress={() => { void finalizar(); }}
          disabled={finalizando || isCanceling || !temSerieValida}
          style={({ pressed }) => [
            styles.finalizarButton,
            pressed ? styles.finalizarButtonPressed : null,
            (finalizando || isCanceling || !temSerieValida) ? styles.finalizarButtonDisabled : null,
          ]}
        >
          <Text style={styles.finalizarButtonText}>
            {finalizando ? t('sessao.ativa.finalizando') : t('sessao.ativa.finalizarSessaoBtn')}
          </Text>
        </Pressable>

        <Pressable
          onPress={handleCancelar}
          disabled={finalizando || isCanceling}
          style={({ pressed }) => [
            styles.cancelarButton,
            pressed ? styles.cancelarButtonPressed : null,
            (finalizando || isCanceling) ? styles.cancelarButtonDisabled : null,
          ]}
        >
          <Text style={styles.cancelarButtonText}>
            {isCanceling ? t('sessao.ativa.cancelando') : t('sessao.ativa.cancelarSessaoBtn')}
          </Text>
        </Pressable>
      </View>

      <ConfirmDialog
        visible={confirmCancelarVisible}
        title={t('sessao.ativa.cancelarSessaoBtn')}
        message={t('sessao.ativa.cancelarSessaoMessage')}
        confirmLabel={t('sessao.ativa.cancelarSessaoBtn')}
        cancelLabel={t('common.back')}
        destructive
        onConfirm={() => {
          setConfirmCancelarVisible(false);
          void onCancelar();
        }}
        onCancel={() => setConfirmCancelarVisible(false)}
      />
    </ScrollView>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.background },
    content: { paddingHorizontal: 20, paddingTop: 24, paddingBottom: 40, gap: 16 },
    loadingContainer: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    loadingText: { color: c.textSecondary, fontSize: 15 },
    heroCard: { backgroundColor: c.hero, borderRadius: 24, padding: 22, gap: 8 },
    eyebrow: { color: c.heroSubtext, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1 },
    title: { color: c.heroText, fontSize: 26, fontWeight: '800' },
    description: { color: c.heroDescription, fontSize: 14 },
    errorMessage: { color: c.error, fontSize: 14, fontWeight: '600', paddingHorizontal: 4 },
    actionsCard: { backgroundColor: c.card, borderRadius: 20, padding: 16, gap: 12, borderWidth: 1, borderColor: c.cardBorder },
    secondaryButton: { borderRadius: 14, paddingVertical: 12, alignItems: 'center', borderWidth: 1.5, borderColor: c.textPrimary },
    secondaryButtonPressed: { opacity: 0.7 },
    secondaryButtonText: { color: c.textPrimary, fontSize: 14, fontWeight: '700' },
    finalizarButton: { borderRadius: 16, paddingVertical: 14, alignItems: 'center', backgroundColor: c.accent },
    finalizarButtonPressed: { opacity: 0.9 },
    finalizarButtonDisabled: { opacity: 0.5 },
    finalizarButtonText: { color: c.accentText, fontSize: 15, fontWeight: '800' },
    cancelarButton: { borderRadius: 16, paddingVertical: 12, alignItems: 'center', borderWidth: 1.5, borderColor: c.error },
    cancelarButtonPressed: { opacity: 0.7 },
    cancelarButtonDisabled: { opacity: 0.4 },
    cancelarButtonText: { color: c.error, fontSize: 14, fontWeight: '700' },
    grupoCard: { borderRadius: 16, borderWidth: 2, overflow: 'hidden', backgroundColor: c.card, borderColor: c.cardBorder },
    grupoCardRealizado: { opacity: 0.55 },
    grupoHeader: { paddingHorizontal: 14, paddingVertical: 6 },
    grupoHeaderText: { color: '#fff', fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.8 },
    grupoFeitoBadge: { color: c.accentInk, fontSize: 15, fontWeight: '800' },
    grupoBody: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, gap: 12 },
    grupoExercicios: { flex: 1 },
    grupoItemRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 5, gap: 10 },
    grupoItemThumb: { width: 40, height: 40, borderRadius: 8, flexShrink: 0, backgroundColor: c.card },
    grupoItemThumbOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.30)', alignItems: 'center', justifyContent: 'center' },
    grupoItemThumbIcon: { color: '#fff', fontSize: 10, fontWeight: '800' },
    grupoItemInfo: { flex: 1, gap: 2 },
    grupoItemNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
    grupoItemTecnicaBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5 },
    grupoItemTecnicaBadgeText: { color: '#fff', fontSize: 9, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.4 },
    grupoItemDivider: { height: 1, backgroundColor: c.cardBorder },
    grupoItemNome: { color: c.textPrimary, fontSize: 15, fontWeight: '800' },
    grupoItemMeta: { color: c.textSecondary, fontSize: 13 },
    grupoProgressCol: { alignItems: 'flex-end', gap: 4 },
    grupoProgressRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    grupoDot: { width: 10, height: 10, borderRadius: 5 },
    grupoDotFilled: { backgroundColor: c.accent },
    grupoDotDone: { backgroundColor: c.success },
    grupoDotEmpty: { backgroundColor: c.cardBorder },
    grupoProgressLabel: { color: c.textSecondary, fontSize: 11, fontWeight: '700' },
    grupoProgressLabelDone: { color: c.success },
    grupoArrow: { color: c.textLabel, fontSize: 20, fontWeight: '300' },
  });
}
