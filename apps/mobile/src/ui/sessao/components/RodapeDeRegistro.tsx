import { type ReactNode, useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '../../shared/theme';

interface Props {
  /** Avisos da sessão (falha de gravação, "Desfazer"): ficam acima do botão. */
  children?: ReactNode;
  erro: string | null;
  /** `null`: não há série a registrar (exercício concluído). */
  registro: { rotulo: string; gravando: boolean; onPress: () => void } | null;
}

/** Nada vem abaixo do botão: um aviso que surge encolhe a rolagem e o botão não sai do lugar. */
export function RodapeDeRegistro({ children, erro, registro }: Props) {
  const c = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);

  return (
    <View testID="rodape-de-registro">
      {children}
      {registro ? (
        <View style={styles.faixa}>
          {erro ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.erro}>{erro}</Text> : null}
          <Pressable
            onPress={registro.onPress}
            disabled={registro.gravando}
            accessibilityRole="button"
            accessibilityLabel={registro.rotulo}
            accessibilityState={{ disabled: registro.gravando, busy: registro.gravando }}
            style={({ pressed }) => [
              styles.botao,
              pressed && !registro.gravando ? { opacity: 0.85 } : null,
              registro.gravando ? { opacity: 0.6 } : null,
            ]}
          >
            <Text style={styles.botaoTexto}>{registro.rotulo}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    // `card`: o vermelho de erro do tema claro só tem contraste suficiente sobre ele.
    faixa: { backgroundColor: c.card, borderTopWidth: 1, borderTopColor: c.cardBorder, paddingHorizontal: 20, paddingVertical: 10, gap: 8 },
    erro: { color: c.error, fontSize: 13 },
    botao: { backgroundColor: c.accent, borderRadius: 16, minHeight: 52, paddingHorizontal: 16, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
    botaoTexto: { color: c.accentText, fontSize: 16, fontWeight: '800' },
  });
}
