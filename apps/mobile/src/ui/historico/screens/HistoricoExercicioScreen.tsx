import { useMemo } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { exerciseNameLabel } from '../../exercises/exerciseNameLabel';
import { SessionSeriesTable } from '../../shared/components/SessionSeriesTable';
import { useAndroidBack } from '../../shared/hooks/useAndroidBack';
import { useT } from '../../shared/i18n';
import { formatKgCompacto } from '../../shared/i18n/formatters';
import { useLocale } from '../../shared/i18n/localeContext';
import { LineChart } from '../../shared/LineChart';
import { useTheme } from '../../shared/theme';
import { HistoricoProgressaoPanel } from '../components/HistoricoProgressaoPanel';
import { UltimaAnteriorCard } from '../components/UltimaAnteriorCard';
import type { HistoricoExercicioControllerState } from '../hooks/useHistoricoExercicioController';

export function HistoricoExercicioScreen({
  viewModel,
  resumo,
  isLoading,
  errorMessage,
  onRetry,
  onBack,
}: HistoricoExercicioControllerState) {
  const c = useTheme();
  const t = useT();
  const locale = useLocale();
  const styles = useMemo(() => makeStyles(c), [c]);
  useAndroidBack(onBack);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <Pressable onPress={onBack} hitSlop={12} style={({ pressed }) => [styles.backButton, pressed ? styles.backPressed : null]}>
          <Text style={styles.backText}>{t('common.backArrow')}</Text>
        </Pressable>
      </View>

      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>{t('historico.exercicio.eyebrow')}</Text>
        <Text style={styles.title}>{exerciseNameLabel(viewModel.exercicioNome)}</Text>
      </View>

      {!isLoading && !errorMessage && resumo ? <UltimaAnteriorCard resumo={resumo} /> : null}

      {!isLoading && viewModel.plateau ? (
        <View style={styles.plateauBanner}>
          <Text style={styles.plateauTitle}>{t('historico.exercicio.plateauTitle')}</Text>
          <Text style={styles.plateauText}>{viewModel.plateau.mensagem}</Text>
        </View>
      ) : null}

      {!isLoading && !errorMessage && viewModel.progressao ? <HistoricoProgressaoPanel progressao={viewModel.progressao} /> : null}
      {!isLoading && !errorMessage && !viewModel.progressao && viewModel.rm1ChartPoints.length >= 1 ? (
        <View style={styles.chartCard}>
          <Text style={styles.chartTitle}>{t('historico.exercicio.chartTitle')}</Text>
          <LineChart
            points={viewModel.rm1ChartPoints}
            formatValue={(v) => formatKgCompacto(v, locale)}
            markMax
          />
        </View>
      ) : null}

      {isLoading ? (
        <ActivityIndicator size="large" color={c.accent} style={styles.loading} />
      ) : errorMessage ? (
        // Erro NÃO pode cair no empty state: "sem histórico" para um exercício
        // que tem histórico induzia o usuário ao erro, sem como tentar de novo.
        <View style={styles.card}>
          <Text style={styles.emptyState}>{errorMessage}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => { void onRetry(); }}
            style={({ pressed }) => [styles.retryButton, pressed ? { opacity: 0.8 } : null]}
          >
            <Text style={styles.retryButtonText}>{t('historico.errors.retry')}</Text>
          </Pressable>
        </View>
      ) : viewModel.emptyStateMessage ? (
        <View style={styles.card}>
          <Text style={styles.emptyState}>{viewModel.emptyStateMessage}</Text>
        </View>
      ) : (
        <View style={styles.card}>
          <Text style={styles.execucoesTitle}>{t('historico.exercicio.execucoesTitle')}</Text>
          <SessionSeriesTable rows={viewModel.sessionRows} showVolume />
        </View>
      )}
    </ScrollView>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.background },
    content: { paddingHorizontal: 20, paddingTop: 6, paddingBottom: 40, gap: 16 },
    // Altura própria: o hitSlop não passa da área do pai. As margens mantêm o texto e o cartão onde estavam.
    header: { marginBottom: -10 },
    backButton: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start' },
    backText: { color: c.accentInk, fontSize: 15, fontWeight: '700' },
    backPressed: { opacity: 0.6 },
    heroCard: { backgroundColor: c.hero, borderRadius: 24, padding: 22, gap: 8 },
    eyebrow: {
      color: c.heroSubtext,
      fontSize: 12,
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: 1,
    },
    title: { color: c.heroText, fontSize: 26, fontWeight: '800' },
    loading: { marginTop: 40 },
    chartCard: {
      backgroundColor: c.card,
      borderRadius: 24,
      padding: 20,
      gap: 12,
      borderWidth: 1,
      borderColor: c.cardBorder,
    },
    chartTitle: { color: c.textPrimary, fontSize: 16, fontWeight: '800' },
    plateauBanner: {
      backgroundColor: c.warningBg,
      borderRadius: 24,
      padding: 18,
      gap: 6,
      borderWidth: 1,
      borderColor: c.warningBorder,
    },
    plateauTitle: { color: c.warning, fontSize: 14, fontWeight: '800' },
    plateauText: { color: c.warning, fontSize: 13, lineHeight: 18 },
    card: {
      backgroundColor: c.card,
      borderRadius: 24,
      padding: 18,
      gap: 14,
      borderWidth: 1,
      borderColor: c.cardBorder,
    },
    emptyState: { color: c.textSecondary, fontSize: 14, lineHeight: 20 },
    retryButton: { marginTop: 12, alignSelf: 'flex-start', backgroundColor: c.accent, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10 },
    retryButtonText: { color: c.accentText, fontSize: 14, fontWeight: '700' },
    execucoesTitle: { color: c.textPrimary, fontSize: 16, fontWeight: '800' },
  });
}
