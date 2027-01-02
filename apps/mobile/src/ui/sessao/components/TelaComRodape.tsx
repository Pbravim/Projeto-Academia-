import { type ReactNode, useRef, useState } from 'react';
import { View } from 'react-native';

import { AreaComTeclado } from '../../shared/components/AreaComTeclado';

/**
 * Rolagem em cima e rodapé fixo embaixo, os dois subindo com o teclado. O que é `absolute` entre os
 * `children` (a pílula do descanso) se posiciona na área da rolagem e nunca cobre o rodapé.
 */
export function TelaComRodape({ rodape, children }: { rodape: ReactNode; children: ReactNode }) {
  const ref = useRef<View>(null);
  const [topo, setTopo] = useState(0);
  // A tela começa abaixo do topo do app, e a área do teclado só conhece a posição relativa ao pai.
  const medir = () => ref.current?.measureInWindow?.((_x, y) => { if (Number.isFinite(y)) setTopo(y); });

  return (
    <View ref={ref} testID="tela-com-rodape" collapsable={false} onLayout={medir} style={estilos.cheio}>
      <AreaComTeclado style={estilos.cheio} deslocamento={topo}>
        <View testID="area-da-rolagem" style={estilos.cheio}>{children}</View>
        {rodape}
      </AreaComTeclado>
    </View>
  );
}

const estilos = { cheio: { flex: 1 } } as const;
