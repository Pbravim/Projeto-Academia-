import { useRef, useState } from 'react';

/** Um envio por vez: um segundo toque durante a espera não repete a ação. `enviando` é só para exibir. */
export function useEnvioUnico() {
  const emCursoRef = useRef(false);
  const [enviando, setEnviando] = useState(false);
  const enviar = async (acao: () => Promise<void>): Promise<void> => {
    if (emCursoRef.current) return;
    emCursoRef.current = true;
    setEnviando(true);
    try {
      await acao();
    } finally {
      emCursoRef.current = false;
      setEnviando(false);
    }
  };
  return { enviando, enviar };
}
