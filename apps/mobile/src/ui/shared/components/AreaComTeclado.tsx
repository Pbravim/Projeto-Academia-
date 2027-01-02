import type { ReactNode } from 'react';
import { KeyboardAvoidingView, type StyleProp, type ViewStyle } from 'react-native';

/**
 * Abre espaço para o teclado, nas duas plataformas: no Android de borda a borda
 * a janela não encolhe sozinha, e uma `KeyboardAvoidingView` sem `behavior` não faz nada.
 */
export function AreaComTeclado({ style, deslocamento, children }: {
  style?: StyleProp<ViewStyle>;
  /** Distância do topo da janela até a área, quando ela não começa no topo. */
  deslocamento?: number;
  children: ReactNode;
}) {
  return <KeyboardAvoidingView style={style} behavior="padding" keyboardVerticalOffset={deslocamento}>{children}</KeyboardAvoidingView>;
}
