import { useCallback, useRef, useState } from 'react';

import { type FalhaDeSenha, falhaDeSenha } from '../../application/auth/falhaDeSenha';

/** Um envio por vez; devolve se deu certo e guarda a falha para a tela mostrar. */
export function useEnvioDeSenha() {
  const emCurso = useRef(false);
  const [enviando, setEnviando] = useState(false);
  const [falha, setFalha] = useState<FalhaDeSenha>();

  const enviar = useCallback(async (acao: () => Promise<void>): Promise<boolean> => {
    if (emCurso.current) return false;
    emCurso.current = true;
    setEnviando(true);
    setFalha(undefined);
    try {
      await acao();
      return true;
    } catch (erro) {
      setFalha(falhaDeSenha(erro));
      return false;
    } finally {
      emCurso.current = false;
      setEnviando(false);
    }
  }, []);

  return { enviando, falha, enviar };
}
