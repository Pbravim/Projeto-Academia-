import { type ReactNode, type Ref, useId, useState } from 'react';

import { useFocoDeVolta } from '../foco';

import type { EstadoDaPublicacaoDe } from './publicacaoBase';

interface Textos {
  publicar: string;
  publicando: string;
  /** Aviso de que a versão nova passa por cima da publicada. */
  porCima: (versao: number) => string;
}

interface Props<T> {
  /** Não impede publicar. */
  aviso?: string | null;
  /** Destacado na confirmação da versão nova. */
  alerta?: ReactNode;
  /** `false` enquanto falta uma escolha na confirmação. */
  podeConfirmar?: boolean;
  /** Exercícios sem séries e repetições (ou duração): ditos antes de publicar, sem impedir. */
  semSeries?: string[];
  estado: EstadoDaPublicacaoDe<T>;
  erros: string[];
  textos: Textos;
  /** Só na edição do que já está publicado. */
  versaoPublicada?: number;
  onPublicar: () => void;
  onConfirmar: () => void;
  onCancelar: () => void;
}

/** O botão de publicar, o aviso de nova versão, os erros e o que acontece com o rascunho. */
export function Rodape<T extends { versaoBase?: number }>(props: Props<T>) {
  const { estado: { fase, rascunho }, versaoPublicada, semSeries = [] } = props;
  const editando = versaoPublicada !== undefined;
  // Na ficha nova não há confirmação de versão: a revisão do que falta abre por aqui.
  // Vale só para o rascunho em que se clicou: qualquer mudança fecha o aviso, e ele não reabre sozinho.
  const [pedidoSobre, setPedidoSobre] = useState<T | null>(null);
  const revisando = pedidoSobre === rascunho && !editando && fase === 'editando' && semSeries.length > 0;
  const botaoPublicar = useFocoDeVolta(fase === 'confirmando' || (fase === 'enviando' && editando) || revisando, rascunho);
  const descricao = useId();
  return (
    <RodapeEmPassos {...props} botao={botaoPublicar} descricao={descricao} revisando={revisando}
      onRevisando={(abrir) => setPedidoSobre(abrir ? rascunho : null)} />
  );
}

export function RodapeEmPassos<T extends { versaoBase?: number }>({
  estado, erros, textos, versaoPublicada, aviso, alerta, podeConfirmar = true, semSeries = [], onPublicar, onConfirmar, onCancelar,
  botao, descricao, revisando, onRevisando,
}: Props<T> & { botao?: Ref<HTMLButtonElement>; descricao?: string; revisando: boolean; onRevisando: (revisando: boolean) => void }) {
  const { rascunho, fase, falha, guardado } = estado;
  const enviando = fase === 'enviando';
  const editando = versaoPublicada !== undefined;
  const desatualizado = editando && rascunho.versaoBase !== undefined && rascunho.versaoBase !== versaoPublicada;
  const confirmando = fase === 'confirmando' || (enviando && editando);
  const falta = semSeries.length > 0;
  const publicar = () => {
    if (falta && !editando) onRevisando(true);
    else onPublicar();
  };
  const voltar = () => {
    if (editando) onCancelar();
    else onRevisando(false);
  };
  const seguir = () => {
    if (editando) return onConfirmar();
    onRevisando(false);
    onPublicar();
  };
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
      {confirmando || revisando ? (
        <div className="aviso" role="alertdialog" aria-label={editando ? 'Confirmar nova versão' : 'Faltam séries e repetições'}
          // O `alerta` fica de fora: ele pode ter campos, que não cabem numa descrição.
          aria-describedby={[editando && `${descricao}-versao`, falta && `${descricao}-falta`].filter(Boolean).join(' ')}>
          {editando && <p id={`${descricao}-versao`}>{textos.porCima(versaoPublicada!)}</p>}
          {alerta}
          {falta && (
            <div id={`${descricao}-falta`}>
              <p>Faltam séries e repetições (ou duração). O aluno vai ver “Séries e repetições não informadas” em:</p>
              <ul>{semSeries.map((nome, indice) => <li key={indice}>{nome}</li>)}</ul>
            </div>
          )}
          <div className="confirmar">
            <button type="button" className="discreto" autoFocus disabled={enviando} onClick={voltar}>
              {falta ? 'Voltar e preencher' : 'Cancelar'}
            </button>
            <button type="button" className="acao" disabled={enviando || !podeConfirmar || (!editando && erros.length > 0)} onClick={seguir}>
              {enviando ? textos.publicando : falta ? 'Publicar assim mesmo' : 'Confirmar nova versão'}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" ref={botao} disabled={enviando || erros.length > 0} onClick={publicar}>
          {enviando ? textos.publicando : editando ? 'Publicar nova versão' : textos.publicar}
        </button>
      )}
    </div>
  );
}
