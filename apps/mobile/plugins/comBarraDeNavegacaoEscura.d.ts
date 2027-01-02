import type { AndroidConfig, ConfigPlugin } from 'expo/config-plugins';

declare const comBarraDeNavegacaoEscura: ConfigPlugin & {
  aplicarBarraDeNavegacaoEscura: (
    estilos: AndroidConfig.Resources.ResourceXML,
  ) => AndroidConfig.Resources.ResourceXML;
};

export const aplicarBarraDeNavegacaoEscura: typeof comBarraDeNavegacaoEscura.aplicarBarraDeNavegacaoEscura;
export default comBarraDeNavegacaoEscura;
