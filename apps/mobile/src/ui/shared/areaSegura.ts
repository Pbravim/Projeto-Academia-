import { createContext, useContext } from 'react';

/**
 * Margens da área segura (barra de status e de gestos), fornecidas por quem monta o app.
 * Uma janela `Modal` ocupa a tela inteira e precisa delas; sem provedor, valem zero.
 */
export const AreaSeguraContext = createContext({ top: 0, bottom: 0 });

export function useAreaSegura() {
  return useContext(AreaSeguraContext);
}
