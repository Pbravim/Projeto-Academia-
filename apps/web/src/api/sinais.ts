/**
 * Um sinal que aborta quando qualquer um dos dados aborta. `AbortSignal.any` falta em navegadores
 * de antes de 2024 (Safari abaixo do 17.4); lá o efeito é montado à mão.
 */
export function qualquerSinal(sinais: AbortSignal[]): AbortSignal {
  const any = (AbortSignal as { any?: (sinais: AbortSignal[]) => AbortSignal }).any;
  if (typeof any === 'function') return any.call(AbortSignal, sinais);
  const controle = new AbortController();
  for (const sinal of sinais) {
    if (sinal.aborted) { controle.abort(sinal.reason); break; }
    sinal.addEventListener('abort', () => controle.abort(sinal.reason), { once: true, signal: controle.signal });
  }
  return controle.signal;
}
