import type { Ref } from 'react';

/** Saída de uma tela. Com uma publicação sem resposta, fica bloqueada e diz o motivo. */
export function Voltar({ rotulo, bloqueado, onVoltar, ref }: {
  rotulo: string; bloqueado: boolean; onVoltar: () => void; ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <>
      <button type="button" ref={ref} className="discreto" disabled={bloqueado} onClick={onVoltar}>{rotulo}</button>
      <p className="vazio" aria-live="polite">{bloqueado && 'Enviando: aguarde a resposta antes de sair.'}</p>
    </>
  );
}
