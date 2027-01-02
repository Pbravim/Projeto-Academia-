import { useMemo } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { useTheme } from '../../shared/theme';

interface Props {
  rotulo: string;
  onPress: () => void;
  /** `principal` é laranja cheio: só quando não há série a registrar na tela. */
  variante: 'principal' | 'contorno' | 'concluir' | 'neutro';
  disabled: boolean;
  ocupado?: boolean;
}

/** Botão do fim da rolagem: concluir, seguir adiante ou retomar. */
export function BotaoDeNavegacao({ rotulo, onPress, variante, disabled, ocupado = false }: Props) {
  const c = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ busy: ocupado, disabled }}
      style={({ pressed }) => [styles.botao, styles[variante], pressed ? { opacity: 0.8 } : null, disabled ? { opacity: 0.4 } : null]}
    >
      <Text style={[styles.texto, styles[`${variante}Texto`]]}>{rotulo}</Text>
    </Pressable>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    botao: { borderRadius: 14, minHeight: 48, paddingVertical: 11, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
    texto: { fontSize: 15, fontWeight: '800' },
    principal: { backgroundColor: c.accent },
    principalTexto: { color: c.accentText },
    contorno: { backgroundColor: c.cardAlt, borderWidth: 1.5, borderColor: c.accent },
    contornoTexto: { color: c.accentInk },
    concluir: { borderWidth: 1.5, borderColor: c.success },
    concluirTexto: { color: c.success, fontSize: 14, fontWeight: '700' },
    neutro: { marginTop: 10, backgroundColor: c.card, borderWidth: 1, borderColor: c.cardBorder },
    neutroTexto: { color: c.textSecondary },
  });
}
