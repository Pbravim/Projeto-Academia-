import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Pressable, type StyleProp, StyleSheet, Text, type ViewStyle } from 'react-native';

import { useTheme } from '../theme';

export type NomeDoIcone = ComponentProps<typeof Ionicons>['name'];

/** Botão só de ícone, com alvo de 48. O rótulo não aparece na tela, mas é o nome do botão. */
export function BotaoIcone({ icone, rotulo, onPress, cor, disabled = false, expandido, style }: {
  icone: NomeDoIcone;
  rotulo: string;
  onPress: () => void;
  cor: string;
  disabled?: boolean;
  /** Para botão que abre e fecha algo na própria tela. */
  expandido?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { pressedOpacity } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={rotulo} accessibilityState={{ disabled, expanded: expandido }}
      disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.botao, style, pressed ? { opacity: pressedOpacity } : null]}>
      <Ionicons name={icone} size={24} color={cor} />
      <Text style={styles.rotulo}>{rotulo}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  botao: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  rotulo: { position: 'absolute', width: 1, height: 1, opacity: 0 },
});
