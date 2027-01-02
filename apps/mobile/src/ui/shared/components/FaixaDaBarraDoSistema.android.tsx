import { View } from 'react-native';

import { useAreaSegura } from '../areaSegura';
import { useTheme } from '../theme';

/**
 * Faixa da cor do rodapé atrás da barra de navegação do Android, cujos ícones são sempre claros
 * (`plugins/comBarraDeNavegacaoEscura.js`). Vai em todo `Modal` cujo fundo claro chegue à borda.
 * `sobreposta` é para quem já reserva a área segura por `padding`: a faixa só pinta a reserva.
 */
export function FaixaDaBarraDoSistema({ sobreposta = false }: { sobreposta?: boolean }) {
  const { bottom } = useAreaSegura();
  const { tabBar } = useTheme();
  const medidas = { height: bottom, backgroundColor: tabBar };
  const estilo = sobreposta ? { position: 'absolute' as const, right: 0, bottom: 0, left: 0, ...medidas } : medidas;
  return <View style={estilo} />;
}
