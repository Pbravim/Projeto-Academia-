import { useEffect, useRef } from 'react';
import { Linking } from 'react-native';

import { codigoDoLink } from '../../../domain/treinos/codigo/codigoTreino';

export interface LinkDeTreino {
  codigo: string;
  /** Distingue dois toques no mesmo link. */
  id: number;
}

/** Ouve os links `academia://treino`, na abertura do app e com ele aberto. Não guarda o código. */
export function EntradaLinkTreino({ onLink }: { onLink: (link: LinkDeTreino) => void }) {
  const sequencia = useRef(0);
  useEffect(() => {
    let ativo = true;
    let recebeu = false;
    const receber = (url: string | null) => {
      const codigo = codigoDoLink(url);
      if (!codigo) return;
      recebeu = true;
      sequencia.current += 1;
      onLink({ codigo, id: sequencia.current });
    };
    const inscricao = Linking.addEventListener('url', ({ url }) => receber(url));
    void Linking.getInitialURL()
      .then((url) => { if (ativo && !recebeu) receber(url); })
      .catch(() => undefined);
    return () => { ativo = false; inscricao.remove(); };
  }, [onLink]);
  return null;
}
