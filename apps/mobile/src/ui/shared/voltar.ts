import { createContext, useCallback, useContext, useEffect, useRef } from 'react';

import { useTabActive } from './tabActivity';

/**
 * O que está aberto DENTRO de uma aba (formulário, painel) e deve fechar com o
 * voltar do Android antes de a navegação por abas agir. O shell (`MobileApp`)
 * é o único dono do `BackHandler` para isto e consulta a pilha: o último a
 * abrir é o primeiro a fechar. Telas inteiras (ex.: detalhe do exercício)
 * continuam em `useAndroidBack`, que tem prioridade sobre o shell; e um Modal
 * recebe o voltar na própria janela, antes dos dois.
 */
export interface PilhaDeVoltar {
  /** Devolve a função que tira o item da pilha. */
  abrir: (fechar: () => void) => () => void;
  /** Fecha o item do topo; `false` = não havia nada aberto. */
  fecharTopo: () => boolean;
}

export function criarPilhaDeVoltar(): PilhaDeVoltar {
  let itens: { fechar: () => void }[] = [];
  return {
    abrir: (fechar) => {
      const item = { fechar };
      itens.push(item);
      return () => { itens = itens.filter((outro) => outro !== item); };
    },
    fecharTopo: () => {
      const topo = itens.at(-1);
      topo?.fechar();
      return topo !== undefined;
    },
  };
}

/** Sem provedor (telas fora do shell, testes), o voltar não é interceptado. */
export const VoltarContext = createContext<PilhaDeVoltar | null>(null);

/**
 * O voltar de uma tela inteira que tem painéis dentro dela: fecha o painel do
 * topo e, sem nenhum aberto, chama `sair`. Use com `useAndroidBack`.
 */
export function useVoltarDaSubtela(sair: () => void): () => void {
  const pilha = useContext(VoltarContext);
  return useCallback(() => { if (!pilha?.fecharTopo()) sair(); }, [pilha, sair]);
}

/** Enquanto `aberto` e com a aba visível, o voltar do Android chama `fechar`. */
export function useFecharComVoltar(aberto: boolean, fechar: () => void): void {
  const pilha = useContext(VoltarContext);
  const abaAtiva = useTabActive();
  const fecharRef = useRef(fechar);
  useEffect(() => { fecharRef.current = fechar; }, [fechar]);
  useEffect(() => {
    if (!pilha || !aberto || !abaAtiva) return undefined;
    return pilha.abrir(() => fecharRef.current());
  }, [pilha, aberto, abaAtiva]);
}
