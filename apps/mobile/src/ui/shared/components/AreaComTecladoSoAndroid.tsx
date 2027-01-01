import type { ReactNode } from 'react';
import { type StyleProp, View, type ViewStyle } from 'react-native';

/**
 * Para telas em que o iOS já se ajusta sozinho (`automaticallyAdjustKeyboardInsets`
 * no ScrollView, que só existe lá). No Android vale o arquivo `.android`, que abre o espaço.
 */
export function AreaComTecladoSoAndroid({ style, children }: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return <View style={style}>{children}</View>;
}
