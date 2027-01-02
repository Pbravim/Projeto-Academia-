import { useMemo } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { useTheme } from '../../shared/theme';

/** O − ou o + de um campo numérico, com 48 dp. */
export function BotaoDePasso({ sinal, rotulo, editavel, onPress }: {
  sinal: string; rotulo: string; editavel: boolean; onPress: () => void;
}) {
  const c = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={rotulo}
      accessibilityState={{ disabled: !editavel }}
      disabled={!editavel}
      onPress={onPress}
      style={({ pressed }) => [styles.botao, pressed ? { opacity: c.pressedOpacity } : null, editavel ? null : styles.apagado]}
    >
      <Text style={styles.sinal}>{sinal}</Text>
    </Pressable>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    botao: { width: 48, height: 48, borderRadius: 14, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.cardAlt, alignItems: 'center', justifyContent: 'center' },
    sinal: { color: c.textPrimary, fontSize: 24, fontWeight: '700' },
    apagado: { opacity: 0.4 },
  });
}
