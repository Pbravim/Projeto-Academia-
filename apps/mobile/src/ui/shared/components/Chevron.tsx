import { StyleSheet, View } from 'react-native';

/** Seta decorativa de "abrir" (direita) ou "voltar" (esquerda); o rótulo ao lado é que diz a ação. */
export function Chevron({ cor, direcao = 'direita' }: { cor: string; direcao?: 'direita' | 'esquerda' }) {
  return <View style={[styles.seta, { borderColor: cor }, direcao === 'esquerda' ? styles.esquerda : styles.direita]} />;
}

const styles = StyleSheet.create({
  seta: { width: 9, height: 9, borderTopWidth: 2, borderRightWidth: 2, flexShrink: 0 },
  direita: { transform: [{ rotate: '45deg' }] },
  esquerda: { transform: [{ rotate: '-135deg' }] },
});
