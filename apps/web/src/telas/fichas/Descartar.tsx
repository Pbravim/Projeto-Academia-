import { type Ref, useState } from 'react';

import { useFocoDeVolta } from '../foco';

/** Descartar o rascunho pede uma segunda confirmação. */
export function Descartar({ bloqueado, onDescartar }: { bloqueado: boolean; onDescartar: () => void }) {
  const [confirmando, setConfirmando] = useState(false);
  const botao = useFocoDeVolta(confirmando);
  return <DescarteEmDoisPassos {...{ confirmando, bloqueado, onDescartar }} botao={botao} onConfirmando={setConfirmando} />;
}

export function DescarteEmDoisPassos({ confirmando, bloqueado, botao, onConfirmando, onDescartar }: {
  confirmando: boolean; bloqueado: boolean; botao?: Ref<HTMLButtonElement>;
  onConfirmando: (confirmando: boolean) => void; onDescartar: () => void;
}) {
  if (!confirmando) {
    return (
      <button type="button" ref={botao} className="discreto" disabled={bloqueado} onClick={() => onConfirmando(true)}>
        Descartar rascunho
      </button>
    );
  }
  return (
    <div className="confirmar">
      <button type="button" className="discreto" autoFocus onClick={() => onConfirmando(false)}>Manter rascunho</button>
      <button type="button" className="acao perigo" disabled={bloqueado} onClick={onDescartar}>Descartar de vez</button>
    </div>
  );
}
