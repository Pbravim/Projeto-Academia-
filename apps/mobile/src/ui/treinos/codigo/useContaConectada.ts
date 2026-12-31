import { useEffect, useState } from 'react';

import type { CodigosTreinoDaTela } from './tipos';

export function useContaConectada({ contaAtual, aoMudarConta }: Pick<CodigosTreinoDaTela, 'contaAtual' | 'aoMudarConta'>) {
  const [contaId, setContaId] = useState(contaAtual);
  useEffect(() => {
    const atualizar = () => setContaId(contaAtual());
    const cancelar = aoMudarConta(atualizar);
    // A conta pode ter mudado entre a renderização e a inscrição.
    atualizar();
    return cancelar;
  }, [contaAtual, aoMudarConta]);
  return contaId;
}
