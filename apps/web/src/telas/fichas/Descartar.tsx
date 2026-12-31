import { useState } from 'react';

/** Descartar o rascunho pede uma segunda confirmação. */
export function Descartar({ bloqueado, onDescartar }: { bloqueado: boolean; onDescartar: () => void }) {
  const [confirmando, setConfirmando] = useState(false);
  if (!confirmando) {
    return <button type="button" className="discreto" disabled={bloqueado} onClick={() => setConfirmando(true)}>Descartar rascunho</button>;
  }
  return (
    <div className="confirmar">
      <button type="button" className="discreto" onClick={() => setConfirmando(false)}>Manter rascunho</button>
      <button type="button" className="acao perigo" disabled={bloqueado} onClick={onDescartar}>Descartar de vez</button>
    </div>
  );
}
