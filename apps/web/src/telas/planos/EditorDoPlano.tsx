import type { PlanoPrescritoRecebido, PosicaoDoAlunoNoPlano, PrescricaoRecebida, RelatoriosCicloDoVinculo } from '@academia/contracts';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { type EstadoDaConsulta, useConsulta } from '../alunos/consulta';
import { Situacao } from '../alunos/Situacao';
import { Descartar } from '../fichas/Descartar';
import type { Montagem } from '../fichas/montagem';
import type { EstadoDaPublicacaoDe } from '../fichas/publicacaoBase';
import { Rodape } from '../fichas/Rodape';
import { Voltar } from '../fichas/Voltar';

import { BlocoDoRascunho } from './BlocoDoRascunho';
import { EscolhaDaPosicaoDoAluno } from './EscolhaDaPosicaoDoAluno';
import { type EscolhaDaPosicao, posicaoEscolhida, posicaoSugerida, type SituacaoDoAluno, situacaoDoAluno } from './posicao';
import { fichasDisponiveis, PublicacaoDoPlano } from './publicacao';
import {
  adicionarBloco, duracaoInvalida, errosDoPlano, MAXIMO_BLOCOS, mudancasNosBlocos, type RascunhoDoPlano, semNenhumaFicha, totalDeSemanas,
} from './rascunho';

const TEXTOS = {
  publicar: 'Publicar plano',
  publicando: 'Publicando plano…',
  porCima: (versao: number) => `O plano já está publicado (versão ${versao}). O aluno escolhe quando aplicar a versão nova; ao aplicar, ` +
    'ela substitui o que ele mudou no plano. As semanas continuam contadas da data em que ele começou, ' +
    'a não ser que os blocos mudem e você escolha onde ele continua.',
};

export function FormularioDoPlano({
  estado, consulta, onTentar, publicado, situacao = { tipo: 'consultando' }, exigida = false, escolha = null, onEscolher, onAlterar, onPublicar, onConfirmar, onCancelar,
}: {
  estado: EstadoDaPublicacaoDe<RascunhoDoPlano>;
  /** Todas as fichas do vínculo. */
  consulta: EstadoDaConsulta<PrescricaoRecebida[]>;
  onTentar: () => void;
  /** Só na edição de um plano já publicado. */
  publicado?: PlanoPrescritoRecebido;
  /** Posição atual do aluno, pelo relatório de ciclo que ele compartilha. */
  situacao?: SituacaoDoAluno;
  /** A API pediu a posição: a escolha aparece mesmo sem a tela ver mudança nos blocos. */
  exigida?: boolean;
  /** O que o personal escolheu; sem escolha vale a sugestão, se houver. */
  escolha?: EscolhaDaPosicao | null;
  onEscolher?: (escolha: EscolhaDaPosicao) => void;
  onAlterar: (mudanca: (atual: RascunhoDoPlano) => RascunhoDoPlano) => void;
  onPublicar: () => void;
  /** Recebe onde o aluno continua quando a versão nova mexe nos blocos. */
  onConfirmar: (posicao: PosicaoDoAlunoNoPlano | null) => void;
  onCancelar: () => void;
}) {
  const { rascunho, fase } = estado;
  const bloqueado = fase === 'enviando';
  const fichas = consulta.dados;
  const disponiveis = fichas && fichasDisponiveis(fichas).map((ficha) => ficha.id);
  const total = totalDeSemanas(rascunho.blocos);
  const erros = errosDoPlano(rascunho, disponiveis);
  // Rascunho de uma versão anterior não se compara bloco a bloco com a atual.
  const mudancas = publicado && publicado.versao === rascunho.versaoBase ? mudancasNosBlocos(publicado, rascunho) : [];
  const semNome = !rascunho.nome.trim();
  const escolhaVigente = escolha ?? (publicado ? posicaoSugerida(situacao, publicado, rascunho) : null);
  const pedePosicao = exigida || mudancas.length > 0;
  const posicao = pedePosicao ? posicaoEscolhida(escolhaVigente, rascunho) : null;
  return (
    <section className="lista bloco campos" aria-label="Plano">
      <Situacao estado={consulta} onTentar={onTentar}>
        {() => disponiveis?.length === 0 && (
          <p className="aviso">Este aluno não tem ficha publicada disponível. Publique uma ficha antes: os dias do plano apontam para elas.</p>
        )}
      </Situacao>
      <label htmlFor="plano-nome">Nome do plano</label>
      <input id="plano-nome" value={rascunho.nome} maxLength={120} disabled={bloqueado}
        aria-invalid={semNome} aria-describedby="plano-nome-erro"
        onChange={(evento) => onAlterar((atual) => ({ ...atual, nome: evento.target.value }))} />
      <span id="plano-nome-erro" className="erro-campo">{semNome && 'Dê um nome ao plano.'}</span>
      <p className="linha-apoio">
        {rascunho.blocos.some(duracaoInvalida) ? 'Total indisponível: corrija a duração dos blocos.'
          : total === null ? 'Sem fim definido' : `${total} ${total === 1 ? 'semana' : 'semanas'} no total`}
      </p>
      <ul>
        {rascunho.blocos.map((bloco, indice) => (
          <BlocoDoRascunho key={bloco.chave} bloco={bloco} indice={indice} total={rascunho.blocos.length} fichas={fichas}
            bloqueado={bloqueado} onAlterar={onAlterar} />
        ))}
      </ul>
      <button type="button" className="discreto" disabled={bloqueado || rascunho.blocos.length >= MAXIMO_BLOCOS}
        onClick={() => onAlterar(adicionarBloco)}>Adicionar bloco</button>
      <Rodape estado={estado} erros={erros} textos={TEXTOS} versaoPublicada={publicado?.versao}
        aviso={!erros.length && semNenhumaFicha(rascunho) ? 'Todos os dias estão como descanso: o plano vai sem nenhuma ficha.' : null}
        alerta={pedePosicao && (
          <div className="erro">
            <p>Atenção: isto pode levar o aluno para outro bloco no meio do ciclo.</p>
            {exigida && <p role="alert">O servidor pediu a posição do aluno para esta mudança.</p>}
            <ul>{mudancas.map((mudanca) => <li key={mudanca}>{mudanca}</li>)}</ul>
            <EscolhaDaPosicaoDoAluno situacao={situacao} blocos={rascunho.blocos} escolha={escolhaVigente} desabilitado={bloqueado}
              onEscolher={(nova) => onEscolher?.(nova)} />
          </div>
        )}
        podeConfirmar={!pedePosicao || posicao !== null}
        onPublicar={onPublicar} onConfirmar={() => onConfirmar(posicao)} onCancelar={onCancelar} />
    </section>
  );
}

/** Sem plano publicado ou sem leitor, não há o que consultar. */
const semRelatorios = async (): Promise<RelatoriosCicloDoVinculo> => ({ compartilhando: false, relatorios: [] });

export function EditorDoPlano({ montagem, vinculoId, aluno, plano, lerFichas, lerPlanos, lerRelatorios, onSair }: {
  montagem: Montagem; vinculoId: string; aluno: string; plano?: PlanoPrescritoRecebido;
  /** Estável (useCallback). */
  lerFichas: () => Promise<PrescricaoRecebida[]>;
  lerPlanos?: () => Promise<PlanoPrescritoRecebido[]>;
  /** Estável (useCallback). */
  lerRelatorios?: () => Promise<RelatoriosCicloDoVinculo>;
  onSair: () => void;
}) {
  const [publicacao] = useState(() => new PublicacaoDoPlano(montagem, vinculoId, plano, undefined, lerPlanos));
  const estado = useSyncExternalStore(publicacao.acompanhar, () => publicacao.estado, () => publicacao.estado);
  const { estado: consulta, carregar } = useConsulta(lerFichas);
  const { estado: relatorios } = useConsulta((plano && lerRelatorios) || semRelatorios);
  const [escolha, setEscolha] = useState<EscolhaDaPosicao | null>(null);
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
      <FormularioDoPlano estado={estado} consulta={consulta} onTentar={() => void carregar()} publicado={publicacao.publicado}
        situacao={situacaoDoAluno(relatorios, plano?.id ?? '', new Date(), plano)} exigida={publicacao.servidorPediuPosicao} escolha={escolha} onEscolher={setEscolha}
        onAlterar={publicacao.alterar} onPublicar={() => void publicacao.publicar()}
        onConfirmar={(posicao) => { publicacao.posicao = posicao; void publicacao.confirmar(); }}
        onCancelar={publicacao.cancelar} />
      {guardado !== 'intacto' && <Descartar bloqueado={bloqueado} onDescartar={() => { publicacao.descartar(); onSair(); }} />}
    </div>
  );
}
