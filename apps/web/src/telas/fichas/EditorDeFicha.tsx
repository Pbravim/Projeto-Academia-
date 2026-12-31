import type { PrescricaoRecebida } from '@academia/contracts';
import { useState, useSyncExternalStore } from 'react';

import { Catalogo } from './Catalogo';
import { errosDoRascunho } from './conteudo';
import { LinhaDaFicha } from './LinhaDaFicha';
import type { Montagem } from './montagem';
import { type EstadoDaPublicacao, Publicacao } from './publicacao';
import { adicionar, MAXIMO_DE_EXERCICIOS, podeAgrupar, type Rascunho } from './rascunho';
import { Voltar } from './Voltar';

/** O botão de publicar, o aviso de nova versão, os erros e o que acontece com o rascunho. */
export function RodapeDaFicha({ estado, versaoPublicada, onPublicar, onConfirmar, onCancelar }: {
  estado: EstadoDaPublicacao;
  /** Só na edição de uma ficha já publicada. */
  versaoPublicada?: number;
  onPublicar: () => void;
  onConfirmar: () => void;
  onCancelar: () => void;
}) {
  const { rascunho, fase, falha, guardado } = estado;
  const erros = errosDoRascunho(rascunho);
  const enviando = fase === 'enviando';
  const editando = versaoPublicada !== undefined;
  const desatualizado = editando && rascunho.versaoBase !== undefined && rascunho.versaoBase !== versaoPublicada;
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
      {fase === 'confirmando' || (enviando && editando) ? (
        <div className="aviso" role="alertdialog" aria-label="Confirmar nova versão">
          <p>A ficha já está publicada. A nova versão passa por cima da versão {versaoPublicada} para o aluno.</p>
          <div className="confirmar">
            <button type="button" className="discreto" disabled={enviando} onClick={onCancelar}>Cancelar</button>
            <button type="button" className="acao" disabled={enviando} onClick={onConfirmar}>
              {enviando ? 'Publicando ficha…' : 'Confirmar nova versão'}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" disabled={enviando || erros.length > 0} onClick={onPublicar}>
          {enviando ? 'Publicando ficha…' : editando ? 'Publicar nova versão' : 'Publicar ficha'}
        </button>
      )}
    </div>
  );
}

export function EditorDeFicha({ montagem, vinculoId, aluno, ficha, onSair }: {
  montagem: Montagem; vinculoId: string; aluno: string; ficha?: PrescricaoRecebida; onSair: () => void;
}) {
  const [publicacao] = useState(() => new Publicacao(montagem, vinculoId, ficha));
  const estado = useSyncExternalStore(publicacao.acompanhar, () => publicacao.estado, () => publicacao.estado);
  const [descartando, setDescartando] = useState(false);
  const { rascunho, fase, guardado } = estado;
  const bloqueado = fase === 'enviando';

  if (fase === 'publicada') {
    return (
      <div className="resumo">
        <p className="aviso" role="status">{ficha ? 'Nova versão publicada para o aluno.' : 'Ficha publicada para o aluno.'}</p>
        <button type="button" className="discreto" onClick={onSair}>← Voltar ao aluno</button>
      </div>
    );
  }

  const nomear = (nome: string) => publicacao.alterar((atual: Rascunho) => ({ ...atual, nome }));
  return (
    <div className="resumo">
      <Voltar rotulo="← Voltar ao aluno" bloqueado={bloqueado} onVoltar={onSair} />
      <h2>{ficha ? 'Editar ficha publicada' : 'Nova ficha'} · {aluno}</h2>
      <div className="editor">
        <section className="lista bloco campos" aria-label="Ficha">
          <label htmlFor="ficha-nome">Nome da ficha</label>
          <input id="ficha-nome" value={rascunho.nome} maxLength={120} disabled={bloqueado} onChange={(evento) => nomear(evento.target.value)} />
          <h3>Exercícios da ficha ({rascunho.exercicios.length}/{MAXIMO_DE_EXERCICIOS})</h3>
          {rascunho.exercicios.length === 0 && <p className="vazio">Adicione exercícios pelo catálogo.</p>}
          {rascunho.exercicios.some((linha) => linha.agrupado) && (
            <p className="vazio">Exercícios em sequência se movem juntos: nenhum movimento muda quem está agrupado.</p>
          )}
          <ul>
            {rascunho.exercicios.map((linha, indice) => (
              <LinhaDaFicha key={linha.id} linha={linha} indice={indice} total={rascunho.exercicios.length}
                agrupavel={podeAgrupar(rascunho.exercicios, indice)} bloqueado={bloqueado} onAlterar={publicacao.alterar} />
            ))}
          </ul>
          <RodapeDaFicha estado={estado} versaoPublicada={ficha?.versao} onPublicar={() => void publicacao.publicar()}
            onConfirmar={() => void publicacao.confirmar()} onCancelar={publicacao.cancelar} />
          {guardado !== 'intacto' && (descartando ? (
            <div className="confirmar">
              <button type="button" className="discreto" onClick={() => setDescartando(false)}>Manter rascunho</button>
              <button type="button" className="acao perigo" disabled={bloqueado}
                onClick={() => { publicacao.descartar(); onSair(); }}>Descartar de vez</button>
            </div>
          ) : (
            <button type="button" className="discreto" disabled={bloqueado} onClick={() => setDescartando(true)}>Descartar rascunho</button>
          ))}
        </section>
        <Catalogo api={montagem.api} escolhidos={rascunho.exercicios.map(({ id }) => id)}
          bloqueado={bloqueado || rascunho.exercicios.length >= MAXIMO_DE_EXERCICIOS}
          onAdicionar={(item) => publicacao.alterar((atual) => adicionar(atual, item))} />
      </div>
    </div>
  );
}
