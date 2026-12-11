/**
 * Limites dos anexos do chat (#100). O mecanismo (semáforo de processo, 1 transferência por conta e throttle por conta)
 * é compartilhado com as fotos de avaliação e vive em `transferencias-binarias/`.
 */
export {
  ANEXOS_SIMULTANEOS, ANEXOS_SIMULTANEOS_POR_CONTA, anexosSimultaneosDoAmbiente, type EntradaAnexo, ESPERA_ANEXOS_OCUPADOS_S,
  SemaforoAnexos, SemaforoAnexosInterceptor, ThrottlePorContaGuard,
} from '../transferencias-binarias/limites-transferencia';

/** Por conta e por rota, na janela de 1 minuto. */
export const LIMITE_ENVIOS_ANEXO_POR_MINUTO = 20;
export const LIMITE_DOWNLOADS_ANEXO_POR_MINUTO = 60;
