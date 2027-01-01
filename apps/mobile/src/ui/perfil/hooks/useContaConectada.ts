import { useEffect, useState } from 'react';

/** O mínimo da sessão para saber se há conta conectada (e ser avisado quando muda). */
export interface SessaoObservavel {
  isAuthenticated: () => boolean;
  subscribe?: (listener: () => void) => () => void;
}

/**
 * `true`/`false` conforme há conta conectada; `null` quando o app não tem
 * sessão configurada (aí não há o que avisar). Acompanha login, logout e a
 * reidratação da sessão salva, que termina depois da primeira renderização.
 */
export function useContaConectada(session: SessaoObservavel | undefined): boolean | null {
  const [conectada, setConectada] = useState<boolean | null>(() => (session ? session.isAuthenticated() : null));

  useEffect(() => {
    if (!session) {
      setConectada(null);
      return undefined;
    }
    const atualizar = () => setConectada(session.isAuthenticated());
    atualizar();
    return session.subscribe?.(atualizar);
  }, [session]);

  return conectada;
}
