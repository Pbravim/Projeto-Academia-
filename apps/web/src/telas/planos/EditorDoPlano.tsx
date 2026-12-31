import type { PlanoPrescritoRecebido, PrescricaoRecebida } from '@academia/contracts';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { type EstadoDaConsulta, useConsulta } from '../alunos/consulta';
import { Situacao } from '../alunos/Situacao';
import { Descartar } from '../fichas/Descartar';
import type { Montagem } from '../fichas/montagem';
import type { EstadoDaPublicacaoDe } from '../fichas/publicacaoBase';
import { Rodape } from '../fichas/Rodape';
import { Voltar } from '../fichas/Voltar';

import { BlocoDoRascunho } from './BlocoDoRascunho';
import { fichasDisponiveis, PublicacaoDoPlano } from './publicacao';
import { adicionarBloco, errosDoPlano, MAXIMO_BLOCOS, type RascunhoDoPlano, totalDeSemanas } from './rascunho';

const TEXTOS = {
  publicar: 'Publicar plano',
  publicando: 'Publicando plano…',
  porCima: (versao: number) => `O plano já está publicado. A nova versão passa por cima da versão ${versao} para o aluno.`,
};

export function FormularioDoPlano({ estado, consulta, onTentar, versaoPublicada, onAlterar, onPublicar, onConfirmar, onCancelar }: {
  estado: EstadoDaPublicacaoDe<RascunhoDoPlano>;
  /** Todas as fichas do vínculo. */
  consulta: EstadoDaConsulta<PrescricaoRecebida[]>;
  onTentar: () => void;
  versaoPublicada?: number;
  onAlterar: (mudanca: (atual: RascunhoDoPlano) => RascunhoDoPlano) => void;
  onPublicar: () => void;
  onConfirmar: () => void;
  onCancelar: () => void;
}) {
  const { rascunho, fase } = estado;
  const bloqueado = fase === 'enviando';
  const fichas = consulta.dados;
  const disponiveis = fichas && fichasDisponiveis(fichas).map((ficha) => ficha.id);
  const total = totalDeSemanas(rascunho.blocos);
  return (
    <section className="lista bloco campos" aria-label="Plano">
      <Situacao estado={consulta} onTentar={onTentar}>
        {() => disponiveis?.length === 0 && (
          <p className="aviso">Este aluno não tem ficha publicada disponível. Publique uma ficha antes: os dias do plano apontam para elas.</p>
        )}
      </Situacao>
      <label htmlFor="plano-nome">Nome do plano</label>
      <input id="plano-nome" value={rascunho.nome} maxLength={120} disabled={bloqueado}
        onChange={(evento) => onAlterar((atual) => ({ ...atual, nome: evento.target.value }))} />
      <p className="linha-apoio">{total === null ? 'Sem fim definido' : `${total} ${total === 1 ? 'semana' : 'semanas'} no total`}</p>
      <ul>
        {rascunho.blocos.map((bloco, indice) => (
          <BlocoDoRascunho key={bloco.chave} bloco={bloco} indice={indice} total={rascunho.blocos.length} fichas={fichas}
            bloqueado={bloqueado} onAlterar={onAlterar} />
        ))}
      </ul>
      <button type="button" className="discreto" disabled={bloqueado || rascunho.blocos.length >= MAXIMO_BLOCOS}
        onClick={() => onAlterar(adicionarBloco)}>Adicionar bloco</button>
      <Rodape estado={estado} erros={errosDoPlano(rascunho, disponiveis)} textos={TEXTOS} versaoPublicada={versaoPublicada}
        onPublicar={onPublicar} onConfirmar={onConfirmar} onCancelar={onCancelar} />
    </section>
  );
}

export function EditorDoPlano({ montagem, vinculoId, aluno, plano, lerFichas, onSair }: {
  montagem: Montagem; vinculoId: string; aluno: string; plano?: PlanoPrescritoRecebido;
  /** Estável (useCallback). */
  lerFichas: () => Promise<PrescricaoRecebida[]>;
  onSair: () => void;
}) {
  const [publicacao] = useState(() => new PublicacaoDoPlano(montagem, vinculoId, plano));
  const estado = useSyncExternalStore(publicacao.acompanhar, () => publicacao.estado, () => publicacao.estado);
  const { estado: consulta, carregar } = useConsulta(lerFichas);
  const { fase, falha, guardado } = estado;
  const bloqueado = fase === 'enviando';

  useEffect(() => {
    publicacao.disponiveis = consulta.dados && fichasDisponiveis(consulta.dados).map((ficha) => ficha.id);
  }, [publicacao, consulta.dados]);
  // Depois de uma recusa, uma ficha pode ter saído do ar: relê para apontar o dia.
  useEffect(() => { if (falha) void carregar(); }, [falha, carregar]);

  if (fase === 'publicada') {
    return (
      <div className="resumo">
        <p className="aviso" role="status">{plano ? 'Nova versão do plano publicada para o aluno.' : 'Plano publicado para o aluno.'}</p>
        <button type="button" className="discreto" onClick={onSair}>← Voltar ao aluno</button>
      </div>
    );
  }

  return (
    <div className="resumo">
      <Voltar rotulo="← Voltar ao aluno" bloqueado={bloqueado} onVoltar={onSair} />
      <h2>{plano ? 'Editar plano publicado' : 'Novo plano'} · {aluno}</h2>
      <FormularioDoPlano estado={estado} consulta={consulta} onTentar={() => void carregar()} versaoPublicada={plano?.versao}
        onAlterar={publicacao.alterar} onPublicar={() => void publicacao.publicar()} onConfirmar={() => void publicacao.confirmar()}
        onCancelar={publicacao.cancelar} />
      {guardado !== 'intacto' && <Descartar bloqueado={bloqueado} onDescartar={() => { publicacao.descartar(); onSair(); }} />}
    </div>
  );
}
