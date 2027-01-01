import { useEffect } from 'react';
import { Appearance } from 'react-native';

import type { ThemePreference } from './theme';

/**
 * Cada janela (`Modal`) escolhe a cor dos botões de navegação do Android pelo modo claro/escuro do sistema, não pelo tema
 * do app: com o aparelho no escuro e o app no claro, saíam brancos sobre fundo claro. Aqui o modo do processo acompanha o
 * tema escolhido, e os diálogos nativos (data, hora) também.
 */
export function useAparenciaDoSistema(preferencia: ThemePreference): void {
  useEffect(() => {
    Appearance.setColorScheme(preferencia === 'system' ? 'unspecified' : preferencia);
  }, [preferencia]);
}
