/** Saída de uma tela. Com uma publicação sem resposta, fica bloqueada e diz o motivo. */
export function Voltar({ rotulo, bloqueado, onVoltar }: { rotulo: string; bloqueado: boolean; onVoltar: () => void }) {
  return (
    <>
      <button type="button" className="discreto" disabled={bloqueado} onClick={onVoltar}>{rotulo}</button>
      <p className="vazio" aria-live="polite">{bloqueado && 'Publicando: aguarde a resposta antes de sair.'}</p>
    </>
  );
}
