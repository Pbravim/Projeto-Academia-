import { useContext, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { CicloDaSemanaContext } from '../../shared/cicloDaSemana';
import { useTheme } from '../../shared/theme';

/** "Semana 2 de 4 · Acumulação" no início da aba Sessão. Some para quem treina sem periodizar. */
export function CicloSemanaCard() {
  const ciclo = useContext(CicloDaSemanaContext);
  const c = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  if (!ciclo) return null;

  return (
    <View style={styles.card} testID="ciclo-semana-card" accessible accessibilityLabel={`${ciclo.linha}. ${ciclo.detalhe}`}>
      <View style={styles.topo}>
        <Text style={styles.titulo}>{ciclo.titulo}</Text>
        <Text style={styles.bloco} numberOfLines={1}>{ciclo.bloco}</Text>
      </View>
      <Text style={styles.detalhe}>{ciclo.detalhe}</Text>
      {ciclo.progresso != null ? (
        <View style={styles.trilho}>
          <View style={[styles.preenchido, { width: `${Math.round(ciclo.progresso * 100)}%` }]} />
        </View>
      ) : null}
      {ciclo.rodape ? <Text style={styles.rodape}>{ciclo.rodape}</Text> : null}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    card: { backgroundColor: c.card, borderRadius: 20, padding: 18, borderWidth: 1, borderColor: c.cardBorder, gap: 6 },
    topo: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
    titulo: { color: c.textPrimary, fontSize: 18, fontWeight: '800' },
    bloco: { color: c.accentInk, fontSize: 14, fontWeight: '800', flexShrink: 1 },
    detalhe: { color: c.textSecondary, fontSize: 13 },
    trilho: { height: 6, borderRadius: 3, backgroundColor: c.cardAlt, overflow: 'hidden', marginTop: 6 },
    preenchido: { height: 6, borderRadius: 3, backgroundColor: c.accent },
    rodape: { color: c.textSecondary, fontSize: 12 },
  });
}
