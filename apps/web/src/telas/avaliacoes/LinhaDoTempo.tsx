import type { Avaliacao, ItemCompartilhado, PaginaItensCompartilhados } from '@academia/contracts';
import { type ReactNode, useCallback, useState } from 'react';

import type { ApiDeAlunos } from '../../api/alunos';
import { type EstadoDaConsulta, useConsulta } from '../alunos/consulta';
import { formatarData, formatarDia, juntarItens } from '../alunos/formato';
import { Situacao } from '../alunos/Situacao';

import { Comparacao, type LeitorDeFotos } from './Comparacao';
import { conferirRevogacao, DEIXOU_DE_COMPARTILHAR } from './compartilhado';
import { FotoProtegida } from './Fotos';
import {
  alternarEscolha, comparavel, escolhidos, juntarRegistros, ORIGEM, porAntiguidade, type Registro, resumoDaAvaliacao,
} from './registros';

const titulo = (registro: Registro): string => {
  if (registro.tipo === 'foto') return `Foto compartilhada em ${formatarData(registro.item.concedidoEm)}`;
  const data = registro.data ? formatarDia(registro.data) : 'data indisponível';
  return `Avaliação de ${data}${registro.tipo === 'propria' && !registro.avaliacao.publicadaEm ? ' · Rascunho' : ''}`;
};

export function ListaDaLinhaDoTempo({ proprias, itens, escolha, onEscolher, onTentarProprias, onTentarItens, onMais, detalhe }: {
  proprias: EstadoDaConsulta<Avaliacao[]>; itens: EstadoDaConsulta<PaginaItensCompartilhados>; escolha: string[];
  onEscolher: (chave: string) => void; onTentarProprias: () => void; onTentarItens: () => void; onMais: () => void;
  detalhe: (registro: Registro) => ReactNode;
}) {
  const registros = juntarRegistros(proprias.dados ?? [], itens.dados?.itens ?? []);
  const marcados = escolhidos(registros, escolha).map(({ chave }) => chave);
  const maisPorVir = Boolean(itens.dados?.proximoCursor);
  const completa = proprias.dados !== null && itens.dados !== null && !maisPorVir;
  return (
    <>
      {registros.length === 0 && completa && <p className="vazio">Nenhum registro: nem seu, nem compartilhado pelo aluno.</p>}
      {registros.filter(comparavel).length >= 2 && <p className="apoio">Marque duas avaliações publicadas para comparar.</p>}
      <ul>
        {registros.map((registro) => (
          <li key={registro.chave} className="linha linha-parada">
            <span className="selo">{ORIGEM[registro.tipo]}</span>
            <span className="linha-nome">{titulo(registro)}</span>
            {registro.tipo === 'propria' && <span className="linha-apoio">{resumoDaAvaliacao(registro.avaliacao)}</span>}
            {registro.tipo === 'compartilhada' && (
              <span className="linha-apoio">
                Revisão {registro.item.revisao}{registro.tambemSua ? ' · é a mesma avaliação que você registrou' : ''}
              </span>
            )}
            {registro.tipo === 'foto' && <span className="linha-apoio">Sem data da foto, pose ou avaliação.</span>}
            {comparavel(registro) && (
              <label className="marcar">
                <input type="checkbox" checked={marcados.includes(registro.chave)}
                  disabled={marcados.length >= 2 && !marcados.includes(registro.chave)} onChange={() => onEscolher(registro.chave)} />
                Comparar <span className="so-leitor">{titulo(registro)}, {ORIGEM[registro.tipo]}</span>
              </label>
            )}
            {detalhe(registro)}
          </li>
        ))}
      </ul>
      {maisPorVir && (
        <p className="apoio">
          Há mais itens compartilhados. Ao carregar, eles entram na ordem das datas e podem aparecer no meio da lista.
        </p>
      )}
      <Fonte nome="Suas avaliações" estado={proprias} onTentar={onTentarProprias} />
      {/* Com páginas já na tela, tentar de novo pede a página seguinte, sem perder o que veio. */}
      <Fonte nome="Compartilhados pelo aluno" estado={itens} onTentar={itens.dados ? onMais : onTentarItens} />
      {maisPorVir && !itens.falha && (
        <button type="button" className="discreto" disabled={itens.carregando} onClick={onMais}>Carregar mais</button>
      )}
    </>
  );
}

/** Carregando ou falha de uma das duas fontes: a outra continua na tela. */
function Fonte<T>({ nome, estado, onTentar }: { nome: string; estado: EstadoDaConsulta<T>; onTentar: () => void }) {
  return (
    <>
      {estado.falha && <p className="vazio">{nome}: a lista está incompleta.</p>}
      <Situacao estado={{ ...estado, dados: null }} onTentar={onTentar}>{() => null}</Situacao>
    </>
  );
}

function DetalheDaFoto({ fotos, vinculoId, item, aoRevogar }: {
  fotos: LeitorDeFotos; vinculoId: string; item: ItemCompartilhado; aoRevogar: () => void;
}) {
  return (
    <ul className="fotos">
      <FotoProtegida key={`${vinculoId}/${item.id}`} rotulo={`foto compartilhada em ${formatarData(item.concedidoEm)}`}
        ler={(desnecessaria) => conferirRevogacao(fotos.abrirFotoCompartilhada(vinculoId, item.id, desnecessaria), aoRevogar)} />
    </ul>
  );
}

export function LinhaDoTempo({ api, vinculoId, fotos, topo, entradas, compartilhada }: {
  api: ApiDeAlunos; vinculoId: string; fotos?: LeitorDeFotos;
  /** Ações acima da lista; recebe as avaliações próprias já carregadas. */
  topo?: (proprias: Avaliacao[]) => ReactNode;
  entradas: (avaliacao: Avaliacao) => ReactNode;
  compartilhada: (item: ItemCompartilhado, aoRevogar: () => void) => ReactNode;
}) {
  const lerProprias = useCallback(() => api.avaliacoes(vinculoId), [api, vinculoId]);
  const lerItens = useCallback(() => api.itensCompartilhados(vinculoId), [api, vinculoId]);
  const proprias = useConsulta(lerProprias);
  const itens = useConsulta(lerItens);
  const [escolha, setEscolha] = useState<string[]>([]);
  const [revogado, setRevogado] = useState(false);
  const { carregar } = itens;
  // O que foi revogado sai da tela: a lista compartilhada é relida do começo.
  const aoRevogar = useCallback(() => { setRevogado(true); void carregar(); }, [carregar]);
  const marcados = escolhidos(juntarRegistros(proprias.estado.dados ?? [], itens.estado.dados?.itens ?? []), escolha);
  const par = marcados.length === 2 ? porAntiguidade(marcados[0], marcados[1]) : null;

  return (
    <>
      {proprias.estado.dados && topo?.(proprias.estado.dados)}
      {revogado && <p className="aviso" role="status">{DEIXOU_DE_COMPARTILHAR} A lista foi atualizada.</p>}
      <ListaDaLinhaDoTempo proprias={proprias.estado} itens={itens.estado} escolha={escolha}
        onEscolher={(chave) => setEscolha(alternarEscolha(marcados.map((registro) => registro.chave), chave))}
        onTentarProprias={() => void proprias.carregar()} onTentarItens={() => void itens.carregar()}
        onMais={() => void itens.mais((atuais) => juntarItens(atuais, (cursor) => api.itensCompartilhados(vinculoId, cursor)))}
        detalhe={(registro) => {
          if (registro.tipo === 'propria') return entradas(registro.avaliacao);
          if (registro.tipo === 'compartilhada') return compartilhada(registro.item, aoRevogar);
          return fotos && <DetalheDaFoto fotos={fotos} vinculoId={vinculoId} item={registro.item} aoRevogar={aoRevogar} />;
        }} />
      {par && (
        <section aria-label="Comparação">
          <h4>Comparação</h4>
          <button type="button" className="discreto" onClick={() => setEscolha([])}>Fechar comparação</button>
          <Comparacao key={`${vinculoId}/${par[0].chave}/${par[1].chave}`} api={api} fotos={fotos} vinculoId={vinculoId} par={par}
            aoRevogar={aoRevogar} />
        </section>
      )}
    </>
  );
}
