import type { ReactNode } from 'react';

import { useFocoDeVolta } from '../foco';

import type { EstadoDaPublicacaoDe } from './publicacaoBase';

interface Textos {
  publicar: string;
  publicando: string;
  /** Aviso de que a versão nova passa por cima da publicada. */
  porCima: (versao: number) => string;
}

/** O botão de publicar, o aviso de nova versão, os erros e o que acontece com o rascunho. */
export function Rodape<T extends { versaoBase?: number }>({
  estado, erros, textos, versaoPublicada, aviso, alerta, podeConfirmar = true, onPublicar, onConfirmar, onCancelar,
}: {
  /** Não impede publicar. */
  aviso?: string | null;
  /** Destacado na confirmação da versão nova. */
  alerta?: ReactNode;
  /** `false` enquanto falta uma escolha na confirmação. */
  podeConfirmar?: boolean;
  estado: EstadoDaPublicacaoDe<T>;
  erros: string[];
  textos: Textos;
  /** Só na edição do que já está publicado. */
  versaoPublicada?: number;
  onPublicar: () => void;
  onConfirmar: () => void;
  onCancelar: () => void;
}) {
  const { rascunho, fase, falha, guardado } = estado;
  const enviando = fase === 'enviando';
  const editando = versaoPublicada !== undefined;
  const desatualizado = editando && rascunho.versaoBase !== undefined && rascunho.versaoBase !== versaoPublicada;
  const confirmando = fase === 'confirmando' || (enviando && editando);
  const botaoPublicar = useFocoDeVolta(confirmando);
  return (
    <div className="rodape">
      {desatualizado && (
        <p className="aviso">
          Este rascunho começou na versão {rascunho.versaoBase}, mas a publicada é a {versaoPublicada}. Descarte o rascunho para partir da atual.
        </p>
      )}
      <div aria-live="polite">
        {erros.length > 0 && (
          // Sem nada mudado ainda, é orientação; depois, erro.
          <ul className={guardado === 'intacto' ? 'aviso' : 'erro'}>{erros.map((erro, indice) => <li key={indice}>{erro}</li>)}</ul>
        )}
        {falha && <p className="erro">{falha}</p>}
        {guardado === 'guardado' && <p className="vazio">Rascunho guardado neste navegador. Se você sair agora, ele continua aqui.</p>}
        {guardado === 'falhou' && <p className="erro">O navegador não deixou guardar o rascunho: se você sair, as mudanças se perdem.</p>}
      </div>
      {aviso && <p className="aviso">{aviso}</p>}
      {confirmando ? (
        <div className="aviso" role="alertdialog" aria-label="Confirmar nova versão">
          <p>{textos.porCima(versaoPublicada!)}</p>
          {alerta}
          <div className="confirmar">
            <button type="button" className="discreto" autoFocus disabled={enviando} onClick={onCancelar}>Cancelar</button>
            <button type="button" className="acao" disabled={enviando || !podeConfirmar} onClick={onConfirmar}>
              {enviando ? textos.publicando : 'Confirmar nova versão'}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" ref={botaoPublicar} disabled={enviando || erros.length > 0} onClick={onPublicar}>
          {enviando ? textos.publicando : editando ? 'Publicar nova versão' : textos.publicar}
        </button>
      )}
    </div>
  );
}
