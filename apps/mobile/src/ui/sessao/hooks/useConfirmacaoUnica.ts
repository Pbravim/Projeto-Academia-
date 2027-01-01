import { useRef, useState } from 'react';

/**
 * Confirmação que executa a ação uma vez por abertura. O estado do React só fecha o diálogo no
 * próximo render, então um segundo toque chegaria antes disso e gravaria tudo de novo: a trava é
 * uma ref. Enquanto a ação roda, a confirmação também não reabre.
 */
export function useConfirmacaoUnica(acao: () => Promise<void>) {
  const [visivel, setVisivel] = useState(false);
  const fase = useRef<'fechada' | 'aberta' | 'executando'>('fechada');

  return {
    visivel,
    abrir: () => {
      if (fase.current === 'executando') return;
      fase.current = 'aberta';
      setVisivel(true);
    },
    cancelar: () => {
      if (fase.current === 'aberta') fase.current = 'fechada';
      setVisivel(false);
    },
    confirmar: async () => {
      if (fase.current !== 'aberta') return;
      fase.current = 'executando';
      setVisivel(false);
      try {
        await acao();
      } finally {
        fase.current = 'fechada';
      }
    },
  };
}
