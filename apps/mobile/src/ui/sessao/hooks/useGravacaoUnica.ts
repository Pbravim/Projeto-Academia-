import { useEffect, useRef, useState } from 'react';

/** `concluiu`: gravou e já marcou o exercício como feito. */
export type ResultadoGravacao = 'falhou' | 'gravou' | 'concluiu';

/**
 * Uma gravação por vez na tela. O estado do React só desabilita o botão no próximo render, então um
 * segundo toque chegaria antes disso e gravaria de novo: a trava é uma ref. `gravando` é só para exibir.
 */
export function useGravacaoUnica() {
  const emCursoRef = useRef<Promise<ResultadoGravacao> | null>(null);
  const saindoRef = useRef(false);
  const naTelaRef = useRef(true);
  const [gravando, setGravando] = useState(false);
  useEffect(() => {
    naTelaRef.current = true;
    return () => { naTelaRef.current = false; };
  }, []);

  return {
    gravando,
    emCurso: () => emCursoRef.current !== null,
    /** Com outra gravação em curso, não executa `acao`. */
    gravar: async (acao: () => Promise<ResultadoGravacao>): Promise<void> => {
      if (emCursoRef.current) return;
      setGravando(true);
      const atual = acao();
      emCursoRef.current = atual;
      try {
        await atual;
      } finally {
        emCursoRef.current = null;
        setGravando(false);
      }
    },
    /**
     * Ação de sair da tela: espera a gravação em curso, recebe o resultado dela e ignora toques repetidos.
     * Se a pessoa voltar durante a espera, a ação não acontece mais.
     */
    aoTerminar: (acao: (resultado: ResultadoGravacao | null) => Promise<void>) => async (): Promise<void> => {
      if (saindoRef.current) return;
      saindoRef.current = true;
      try {
        const resultado = await emCursoRef.current;
        if (naTelaRef.current) await acao(resultado);
      } finally {
        saindoRef.current = false;
      }
    },
  };
}
