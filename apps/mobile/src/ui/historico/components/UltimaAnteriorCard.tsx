import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';
import type { UltimaAnteriorViewModel } from '../presenters/buildUltimaAnteriorViewModel';

/** Última sessão × anterior, em carga e repetições, no topo da tela do exercício. */
export function UltimaAnteriorCard({ resumo }: { resumo: UltimaAnteriorViewModel }) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const { ultima, anterior, variacao } = resumo;

  return (
    <View style={styles.card}>
      <View style={styles.lados}>
        <View style={styles.lado}>
          <Text style={styles.rotulo}>{`${t('dashboard.exercicios.ultima')} · ${ultima.data}`}</Text>
          <Text style={styles.serie}>{ultima.serie}</Text>
        </View>
        {anterior ? (
          <View style={styles.lado}>
            <Text style={styles.rotulo}>{`${t('dashboard.exercicios.anterior')} · ${anterior.data}`}</Text>
            <Text style={[styles.serie, styles.serieAnterior]}>{anterior.serie}</Text>
          </View>
        ) : null}
      </View>
      {variacao ? (
        <Text style={[styles.variacao, variacao.direcao === 'subiu' ? styles.subiu : variacao.direcao === 'caiu' ? styles.caiu : null]}>
          {variacao.texto}
        </Text>
      ) : (
        <Text style={styles.semAnterior}>{t('dashboard.exercicios.semAnterior')}</Text>
      )}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    card: { backgroundColor: c.card, borderRadius: 20, padding: 20, gap: 10, borderWidth: 1, borderColor: c.cardBorder },
    lados: { flexDirection: 'row', gap: 16 },
    lado: { flex: 1, gap: 4 },
    rotulo: { color: c.textLabel, fontSize: 12, fontWeight: '700' },
    serie: { color: c.textPrimary, fontSize: 24, fontWeight: '800' },
    serieAnterior: { color: c.textSecondary },
    variacao: { color: c.textSecondary, fontSize: 16, fontWeight: '800' },
    subiu: { color: c.success },
    caiu: { color: c.error },
    semAnterior: { color: c.textSecondary, fontSize: 13 },
  });
}
