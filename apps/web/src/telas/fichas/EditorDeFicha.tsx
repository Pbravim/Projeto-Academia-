import type { PrescricaoRecebida } from '@academia/contracts';
import { useState, useSyncExternalStore } from 'react';

import { Catalogo } from './Catalogo';
import { errosDoRascunho, semSeriesNemRepeticoes } from './conteudo';
import { DadosDaFicha } from './DadosDaFicha';
import { Descartar } from './Descartar';
import { LinhaDaFicha } from './LinhaDaFicha';
import type { Montagem } from './montagem';
import { type EstadoDaPublicacao, Publicacao } from './publicacao';
import { adicionar, MAXIMO_DE_EXERCICIOS, podeAgrupar, type Rascunho } from './rascunho';
import { Rodape } from './Rodape';
import { Voltar } from './Voltar';

const TEXTOS = {
  publicar: 'Publicar ficha',
  publicando: 'Publicando ficha…',
  porCima: (versao: number) => `A ficha já está publicada. A nova versão passa por cima da versão ${versao} para o aluno.`,
};

export function RodapeDaFicha(props: {
  estado: EstadoDaPublicacao;
  /** Só na edição de uma ficha já publicada. */
  versaoPublicada?: number;
  onPublicar: () => void;
  onConfirmar: () => void;
  onCancelar: () => void;
}) {
  const { rascunho } = props.estado;
  return <Rodape {...props} erros={errosDoRascunho(rascunho)} textos={TEXTOS} semSeries={semSeriesNemRepeticoes(rascunho.exercicios)} />;
}

export function EditorDeFicha({ montagem, vinculoId, aluno, ficha, lerFichas, onSair }: {
  montagem: Montagem; vinculoId: string; aluno: string; ficha?: PrescricaoRecebida; onSair: () => void;
  lerFichas?: () => Promise<PrescricaoRecebida[]>;
}) {
  const [publicacao] = useState(() => new Publicacao(montagem, vinculoId, ficha, undefined, lerFichas));
  const estado = useSyncExternalStore(publicacao.acompanhar, () => publicacao.estado, () => publicacao.estado);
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
          <input id="ficha-nome" value={rascunho.nome} maxLength={120} disabled={bloqueado} aria-invalid={!rascunho.nome.trim()} aria-describedby="ficha-nome-erro"
            onChange={(evento) => nomear(evento.target.value)} />
          <span id="ficha-nome-erro" className="erro-campo">{!rascunho.nome.trim() && 'Dê um nome à ficha.'}</span>
          <DadosDaFicha dados={rascunho} bloqueado={bloqueado}
            onMudar={(campo, valor) => publicacao.alterar((atual) => ({ ...atual, [campo]: valor }))} />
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
          <RodapeDaFicha estado={estado} versaoPublicada={estado.versaoPublicada ?? ficha?.versao} onPublicar={() => void publicacao.publicar()}
            onConfirmar={() => void publicacao.confirmar()} onCancelar={publicacao.cancelar} />
          {guardado !== 'intacto' && <Descartar bloqueado={bloqueado} onDescartar={() => { publicacao.descartar(); onSair(); }} />}
        </section>
        <Catalogo api={montagem.api} escolhidos={rascunho.exercicios.map(({ id }) => id)}
          bloqueado={bloqueado || rascunho.exercicios.length >= MAXIMO_DE_EXERCICIOS}
          onAdicionar={(item) => publicacao.alterar((atual) => adicionar(atual, item))} />
      </div>
    </div>
  );
}
