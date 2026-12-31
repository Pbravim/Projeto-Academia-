import { useEffect, useRef, useState } from 'react';

/** Lembra se o diálogo estava aberto e, quando ele fecha, leva o foco de volta ao botão que o abriu. */
export function criarDevolucaoDeFoco() {
  let estavaAberto = false;
  return (aberto: boolean, botao: { focus: () => void } | null): void => {
    if (estavaAberto && !aberto) botao?.focus();
    estavaAberto = aberto;
  };
}

/** Para o `ref` do botão que abre o diálogo: ele pode sair da tela enquanto o diálogo está aberto. */
export function useFocoDeVolta(aberto: boolean) {
  const botao = useRef<HTMLButtonElement>(null);
  const [acompanhar] = useState(criarDevolucaoDeFoco);
  useEffect(() => { acompanhar(aberto, botao.current); }, [acompanhar, aberto]);
  return botao;
}
