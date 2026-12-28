import { useCallback, useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { PeriodoPeso } from '../../../domain/peso/estatisticasPeso';
import { useT } from '../../shared/i18n';
import { formatKgCompacto } from '../../shared/i18n/formatters';
import { useLocale } from '../../shared/i18n/localeContext';
import { LineChart } from '../../shared/LineChart';
import { useTheme } from '../../shared/theme';
import type { MediaPesoViewModel, PesoEvolucaoViewModel } from '../presenters/buildPesoEvolucaoViewModel';

interface PesoEvolucaoCardProps {
  evolucao: PesoEvolucaoViewModel;
  onChangePeriodo?: (periodo: PeriodoPeso) => void;
}

/** Tendência do peso: período, gráfico com a média móvel, médias e variação. */
export function PesoEvolucaoCard({ evolucao, onChangePeriodo }: PesoEvolucaoCardProps) {
  const c = useTheme();
  const t = useT();
  const locale = useLocale();
  const formatKgEixo = useCallback((v: number) => formatKgCompacto(v, locale), [locale]);
  const styles = useMemo(() => makeStyles(c), [c]);
  const points = useMemo(
    () => evolucao.chartPoints.map((p) => ({ value: p.pesoKg, label: p.label })),
    [evolucao.chartPoints],
  );
  const temMediaMovel = evolucao.mediaMovel.filter((v) => v !== null).length > 1;
  const renderMedia = useCallback((titulo: string, media: MediaPesoViewModel) => (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{titulo}</Text>
      <Text style={styles.statValue}>{media.valor ?? t('peso.semMedia')}</Text>
      {media.variacao ? <Text style={styles.statHint}>{media.variacao}</Text> : null}
    </View>
  ), [styles, t]);

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t('peso.evolucao')}</Text>

      <View style={styles.periodos} accessibilityLabel={t('peso.periodoLabel')}>
        {evolucao.periodos.map((opcao) => (
          <Pressable
            key={String(opcao.valor)}
            testID={`peso-periodo-${opcao.valor}`}
            accessibilityRole="button"
            accessibilityState={{ selected: opcao.selecionado }}
            onPress={() => onChangePeriodo?.(opcao.valor)}
            style={[styles.chip, opcao.selecionado ? styles.chipSelected : null]}
          >
            <Text style={[styles.chipText, opcao.selecionado ? styles.chipTextSelected : null]}>{opcao.label}</Text>
          </Pressable>
        ))}
      </View>

      {evolucao.semDadosNoPeriodo ? (
        <Text style={styles.empty}>{t('peso.semDadosPeriodo')}</Text>
      ) : (
        <>
          <LineChart points={points} formatValue={formatKgEixo} secondaryValues={evolucao.mediaMovel} />
          {temMediaMovel ? <Text style={styles.legend}>{t('peso.legendaMediaMovel')}</Text> : null}
        </>
      )}

      <View style={styles.stats}>
        <View style={styles.stat}>
          <Text style={styles.statLabel}>{t('peso.mediaMovel')}</Text>
          <Text style={styles.statValue}>{evolucao.mediaMovelAtual ?? t('peso.semMedia')}</Text>
        </View>
        <View style={styles.stat}>
          <Text style={styles.statLabel}>{t('peso.variacaoPeriodo')}</Text>
          <Text style={styles.statValue}>{evolucao.variacao ? evolucao.variacao.kg : t('peso.semMedia')}</Text>
          {evolucao.variacao ? <Text style={styles.statHint}>{evolucao.variacao.percentual}</Text> : null}
        </View>
        {renderMedia(t('peso.mediaSemanal'), evolucao.mediaSemanal)}
        {renderMedia(t('peso.mediaMensal'), evolucao.mediaMensal)}
      </View>
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    card: { backgroundColor: c.card, borderRadius: 24, padding: 20, gap: 12, borderWidth: 1, borderColor: c.cardBorder },
    title: { color: c.textPrimary, fontSize: 20, fontWeight: '800' },
    periodos: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: {
      minHeight: 44, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: c.cardBorder,
      backgroundColor: c.cardAlt, alignItems: 'center', justifyContent: 'center',
    },
    chipSelected: { backgroundColor: c.accent, borderColor: c.accent },
    chipText: { color: c.textLabel, fontSize: 13, fontWeight: '700' },
    chipTextSelected: { color: c.accentText },
    empty: { color: c.textSecondary, fontSize: 14, lineHeight: 20 },
    legend: { color: c.textSecondary, fontSize: 12 },
    stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    stat: { flexBasis: '47%', flexGrow: 1, backgroundColor: c.cardAlt, borderRadius: 14, padding: 12, gap: 2 },
    statLabel: { color: c.textLabel, fontSize: 12, fontWeight: '700' },
    statValue: { color: c.textPrimary, fontSize: 18, fontWeight: '800', fontVariant: ['tabular-nums'] },
    statHint: { color: c.textSecondary, fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  });
}
