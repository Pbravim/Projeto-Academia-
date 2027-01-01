import type { ReactNode } from 'react';
import { KeyboardAvoidingView, type StyleProp, type ViewStyle } from 'react-native';

/**
 * Abre espaço para o teclado, nas duas plataformas: no Android de borda a borda
 * a janela não encolhe sozinha, e uma `KeyboardAvoidingView` sem `behavior` não faz nada.
 */
export function AreaComTeclado({ style, children }: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return <KeyboardAvoidingView style={style} behavior="padding">{children}</KeyboardAvoidingView>;
}
