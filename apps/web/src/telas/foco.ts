import { useEffect, useRef, useState } from 'react';

/** Lembra se o diálogo estava aberto e, quando ele fecha, leva o foco de volta ao botão que o abriu. */
export function criarDevolucaoDeFoco() {
  let estavaAberto = false;
  let abertoSobre: unknown;
  return (aberto: boolean, botao: { focus: () => void } | null, conteudo?: unknown): void => {
    // Fechou porque o conteúdo mudou: a pessoa está editando, e o foco fica onde ela está.
    if (estavaAberto && !aberto && conteudo === abertoSobre) botao?.focus();
    if (aberto && !estavaAberto) abertoSobre = conteudo;
    estavaAberto = aberto;
  };
}

/** Para o `ref` de algo que precisa receber o foco quando aparece (com `tabIndex={-1}` se não for botão). */
export function useFocoAoAparecer<T extends HTMLElement>(aparece: boolean) {
  const alvo = useRef<T>(null);
  useEffect(() => { focarSeApareceu(aparece, alvo.current); }, [aparece]);
  return alvo;
}

export function focarSeApareceu(aparece: boolean, alvo: { focus: () => void } | null): void {
  if (aparece) alvo?.focus();
}

/** Para o `ref` do botão que abre o diálogo: ele pode sair da tela enquanto o diálogo está aberto. */
export function useFocoDeVolta(aberto: boolean, conteudo?: unknown) {
  const botao = useRef<HTMLButtonElement>(null);
  const [acompanhar] = useState(criarDevolucaoDeFoco);
  useEffect(() => { acompanhar(aberto, botao.current, conteudo); }, [acompanhar, aberto, conteudo]);
  return botao;
}
