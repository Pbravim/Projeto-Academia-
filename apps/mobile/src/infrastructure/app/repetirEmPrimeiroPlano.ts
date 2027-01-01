import { AppState } from 'react-native';

/**
 * Chama `acao` quando o app volta ao primeiro plano e, enquanto está nele, a cada
 * `intervaloMs`. Devolve como parar.
 */
export function repetirEmPrimeiroPlano(acao: () => void, intervaloMs: number): () => void {
  const relogio = setInterval(() => { if (AppState.currentState === 'active') acao(); }, intervaloMs);
  const ouvinte = AppState.addEventListener('change', (estado) => { if (estado === 'active') acao(); });
  return () => {
    clearInterval(relogio);
    ouvinte.remove();
  };
}
