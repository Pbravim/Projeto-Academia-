import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { PesoResumoViewModel } from '../../peso/presenters/buildPesoResumoViewModel';
import { useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';

interface PesoResumoCardProps {
  resumo: PesoResumoViewModel;
  onPress?: () => void;
}

/** Peso corporal na aba Evolução: atual, média de 7 dias e variação; toca para abrir o peso no Perfil. */
export function PesoResumoCard({ resumo, onPress }: PesoResumoCardProps) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const vazio = resumo.pesoAtual === null;

  return (
    <Pressable
      testID="peso-resumo-card"
      accessibilityRole="button"
      accessibilityLabel={t(vazio ? 'peso.resumo.registrar' : 'peso.resumo.abrir')}
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [styles.card, pressed ? styles.pressed : null]}
    >
      <View style={styles.header}>
        <Text style={styles.title}>{t('peso.resumo.title')}</Text>
        {onPress ? <Text style={styles.chevron}>›</Text> : null}
      </View>
      {vazio ? (
        <Text style={styles.empty}>{t('peso.resumo.vazio')}</Text>
      ) : (
        <View style={styles.stats}>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{resumo.pesoAtual}</Text>
            <Text style={styles.statLabel}>{t('perfil.medidas.peso')}</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{resumo.mediaMovel ?? t('peso.semMedia')}</Text>
            <Text style={styles.statLabel}>{t('peso.mediaMovel')}</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{resumo.variacao ? resumo.variacao.kg : t('peso.semMedia')}</Text>
            <Text style={styles.statLabel}>
              {resumo.variacao ? `${t('peso.periodo.d30')} · ${resumo.variacao.percentual}` : t('peso.periodo.d30')}
            </Text>
          </View>
        </View>
      )}
    </Pressable>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    card: { backgroundColor: c.card, borderRadius: 24, padding: 20, gap: 12, borderWidth: 1, borderColor: c.cardBorder },
    pressed: { opacity: 0.85 },
    header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    title: { color: c.textPrimary, fontSize: 18, fontWeight: '800' },
    chevron: { color: c.textSecondary, fontSize: 22, fontWeight: '700' },
    empty: { color: c.textSecondary, fontSize: 14, lineHeight: 20 },
    stats: { flexDirection: 'row', gap: 10 },
    stat: { flex: 1, gap: 2 },
    statValue: { color: c.textPrimary, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
    statLabel: { color: c.textSecondary, fontSize: 12, fontWeight: '600' },
  });
}
