import { useEffect, useRef, useState } from 'react';

/** `concluiu`: gravou e já marcou o exercício como feito. */
export type ResultadoGravacao = 'falhou' | 'gravou' | 'concluiu';
/** Gravação em curso de cada exercício (ou do primeiro do grupo). */
export type GravacoesEmCurso = Map<string, Promise<ResultadoGravacao>>;

/**
 * Uma gravação por vez em cada exercício. O estado do React só desabilita o botão no próximo render, então um
 * segundo toque chegaria antes disso e gravaria de novo: a trava é o mapa. Com `compartilhadas`, ela também vale
 * para quem sai da tela e volta antes de a gravação terminar. `gravando` é só para exibir.
 */
export function useGravacaoUnica(chave: string, compartilhadas?: GravacoesEmCurso) {
  const [proprias] = useState<GravacoesEmCurso>(() => new Map());
  const gravacoes = compartilhadas ?? proprias;
  const saindoRef = useRef(false);
  const [saindo, setSaindo] = useState(false);
  const naTelaRef = useRef(true);
  const [chaveGravando, setChaveGravando] = useState(() => (gravacoes.has(chave) ? chave : null));
  useEffect(() => {
    naTelaRef.current = true;
    return () => { naTelaRef.current = false; };
  }, []);

  const terminou = () => setChaveGravando((atual) => (atual === chave ? null : atual));
  // Gravação que outra abertura desta tela começou.
  useEffect(() => {
    const emCurso = gravacoes.get(chave);
    if (!emCurso) return;
    setChaveGravando(chave);
    emCurso.then(terminou, terminou);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só ao abrir o exercício; `terminou` muda a cada render e só usa `chave`
  }, [chave, gravacoes]);

  return {
    gravando: chaveGravando === chave,
    /** Uma ação de sair da tela está esperando: o botão dela mostra a espera. */
    saindo,
    emCurso: () => gravacoes.has(chave),
    naTela: () => naTelaRef.current,
    /** Com outra gravação em curso neste exercício, não executa `acao` e devolve `null`. */
    gravar: async (acao: () => Promise<ResultadoGravacao>): Promise<ResultadoGravacao | null> => {
      if (gravacoes.has(chave)) return null;
      setChaveGravando(chave);
      const atual = acao();
      gravacoes.set(chave, atual);
      try {
        return await atual;
      } finally {
        gravacoes.delete(chave);
        terminou();
      }
    },
    /**
     * Ação de sair da tela: espera a gravação em curso, recebe o resultado dela e ignora toques repetidos.
     * Se a pessoa voltar durante a espera, a ação não acontece mais.
     */
    aoTerminar: (acao: (resultado: ResultadoGravacao | null) => Promise<void>) => async (): Promise<void> => {
      if (saindoRef.current) return;
      saindoRef.current = true;
      setSaindo(true);
      try {
        const resultado = await (gravacoes.get(chave) ?? null);
        if (naTelaRef.current) await acao(resultado);
      } finally {
        saindoRef.current = false;
        setSaindo(false);
      }
    },
  };
}
