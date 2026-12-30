import { useContext, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { CicloDaSemanaContext } from '../../shared/cicloDaSemana';
import { type AppLocale, useT } from '../../shared/i18n';
import { formatNumber } from '../../shared/i18n/formatters';
import { useTheme } from '../../shared/theme';

interface Props {
  series: number | null;
  repeticoes: number | null;
  cargaKg: number | null;
  locale: AppLocale;
}

/** "3 × 10 · 20 kg" a partir do que a ficha prescreve; `null` sem séries nem repetições. */
export function textoDaMeta(series: number | null, repeticoes: number | null, cargaKg: number | null, locale: AppLocale): string | null {
  const volume = series != null && repeticoes != null ? `${series} × ${repeticoes}`
    : series != null ? `${series} ×` : repeticoes != null ? `× ${repeticoes}` : null;
  if (!volume) return null;
  return cargaKg != null && cargaKg > 0 ? `${volume} · ${formatNumber(cargaKg, locale)} kg` : volume;
}

/** Meta do exercício na semana do ciclo. Só aparece para quem periodiza e quando a ficha tem meta. */
export function MetaDaSemana({ series, repeticoes, cargaKg, locale }: Props) {
  const ciclo = useContext(CicloDaSemanaContext);
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const meta = textoDaMeta(series, repeticoes, cargaKg, locale);
  if (!ciclo || !meta) return null;

  return (
    <View style={styles.caixa} testID="meta-da-semana">
      <Text style={styles.rotulo}>{t('plano.sessao.metaDaSemana')}</Text>
      <Text style={styles.meta}>{meta}</Text>
      <Text style={styles.ciclo} numberOfLines={1}>{ciclo.linha}</Text>
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    caixa: { backgroundColor: c.cardAlt, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12, gap: 2 },
    rotulo: { color: c.textSecondary, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
    meta: { color: c.textPrimary, fontSize: 16, fontWeight: '800' },
    ciclo: { color: c.accentInk, fontSize: 12, fontWeight: '700' },
  });
}
