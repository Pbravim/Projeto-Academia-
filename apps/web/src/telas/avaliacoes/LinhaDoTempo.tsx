import type { Avaliacao, ItemCompartilhado, PaginaItensCompartilhados } from '@academia/contracts';
import { type ReactNode, useCallback, useState, useSyncExternalStore } from 'react';

import type { ApiDeAlunos } from '../../api/alunos';
import { type EstadoDaConsulta, useConsulta } from '../alunos/consulta';
import { formatarData, formatarDia, juntarItens } from '../alunos/formato';
import { Situacao } from '../alunos/Situacao';

import { Comparacao, type LeitorDeFotos, SecaoDaComparacao } from './Comparacao';
import { DEIXOU_DE_COMPARTILHAR, itemSumiu, lerConcedido, type Revogacao } from './compartilhado';
import { ROTULOS_DAS_POSES } from './formulario';
import { FotoProtegida } from './Fotos';
import {
  comparavel, escolhidos, fotosConcedidas, impedimento, juntarRegistros, ORIGEM, porAntiguidade, type Registro, resumoDaAvaliacao,
} from './registros';
import { SelecaoDaLinha } from './selecao';

const titulo = (registro: Registro): string => {
  if (registro.tipo === 'foto') return `Foto compartilhada em ${formatarData(registro.item.concedidoEm)}`;
  const data = registro.data ? formatarDia(registro.data) : 'data indisponível';
  if (registro.tipo === 'fotos') return `${registro.itens.length === 1 ? 'Foto' : 'Fotos'} da avaliação de ${data}`;
  return `Avaliação de ${data}${registro.tipo === 'propria' && !registro.avaliacao.publicadaEm ? ' · Rascunho' : ''}`;
};

function apoioDasFotos({ tambemSua, avaliacaoId }: Extract<Registro, { tipo: 'fotos' }>): string {
  if (tambemSua) return 'São de uma avaliação que você registrou.';
  return avaliacaoId ? 'A avaliação destas fotos não está na lista carregada.' : 'O aluno compartilhou só as fotos, sem as medidas desta avaliação.';
}

export function ListaDaLinhaDoTempo({ proprias, itens, escolha, onEscolher, onTentarProprias, onTentarItens, onMais, detalhe }: {
  proprias: EstadoDaConsulta<Avaliacao[]>; itens: EstadoDaConsulta<PaginaItensCompartilhados>; escolha: string[];
  onEscolher: (chave: string) => void; onTentarProprias: () => void; onTentarItens: () => void; onMais: () => void;
  detalhe: (registro: Registro) => ReactNode;
}) {
  const registros = juntarRegistros(proprias.dados ?? [], itens.dados?.itens ?? []);
  const marcados = escolhidos(registros, escolha);
  const chaves = marcados.map(({ chave }) => chave);
  const par = marcados.length === 2 ? porAntiguidade(marcados[0], marcados[1]) : null;
  const semAsSuas = proprias.dados === null && Boolean(proprias.falha);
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
            {registro.tipo === 'fotos' && <span className="linha-apoio">{apoioDasFotos(registro)}</span>}
            {registro.tipo === 'foto' && <span className="linha-apoio">Sem data da foto, pose ou avaliação.</span>}
            {registro.tipo === 'compartilhada' && semAsSuas && (
              <span className="linha-apoio">Suas avaliações não carregaram: esta pode ser uma que você mesmo registrou.</span>
            )}
            {comparavel(registro) && (
              <label className="marcar">
                <input type="checkbox" checked={chaves.includes(registro.chave)} disabled={impedimento(registro, marcados) !== null}
                  onChange={() => onEscolher(registro.chave)} />
                Comparar <span className="so-leitor">{titulo(registro)}, {ORIGEM[registro.tipo]}</span>
              </label>
            )}
            {par?.includes(registro) && <span className="linha-apoio">Na coluna {par[0] === registro ? 'Antes' : 'Depois'}.</span>}
            {comparavel(registro) && impedimento(registro, marcados) === 'mesma' && (
              <span className="linha-apoio">É a mesma avaliação que a marcada: não dá para compará-la com ela mesma.</span>
            )}
            {detalhe(registro)}
          </li>
        ))}
      </ul>
      {maisPorVir && (
        <p className="apoio">
          Há mais itens compartilhados. Ao carregar, eles entram na ordem das datas e podem aparecer no meio da lista.
          Fotos ainda não carregadas não entram na comparação.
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

function rotuloDaFoto(item: ItemCompartilhado, indice: number): string {
  if (!item.data) return `foto compartilhada em ${formatarData(item.concedidoEm)}`;
  return `foto ${indice + 1} · ${item.pose ? ROTULOS_DAS_POSES[item.pose] : 'sem pose'} · ${formatarDia(item.data)}`;
}

export function FotosConcedidas({ fotos, vinculoId, itens, revogacao }: {
  fotos: LeitorDeFotos; vinculoId: string; itens: ItemCompartilhado[]; revogacao: Revogacao;
}) {
  if (itens.length === 0) return null;
  return (
    <ul className="fotos">
      {itens.map((item, indice) => (
        <FotoProtegida key={`${vinculoId}/${item.id}`} rotulo={rotuloDaFoto(item, indice)}
          ler={(desnecessaria) => lerConcedido(fotos.abrirFotoCompartilhada(vinculoId, item.id, desnecessaria), `foto/${item.id}`, revogacao)} />
      ))}
    </ul>
  );
}

export function LinhaDoTempo({ api, vinculoId, fotos, topo, entradas, compartilhada }: {
  api: ApiDeAlunos; vinculoId: string; fotos?: LeitorDeFotos;
  /** Ações acima da lista; recebe as avaliações próprias já carregadas. */
  topo?: (proprias: Avaliacao[]) => ReactNode;
  entradas: (avaliacao: Avaliacao) => ReactNode;
  compartilhada: (item: ItemCompartilhado, revogacao: Revogacao) => ReactNode;
}) {
  const lerProprias = useCallback(() => api.avaliacoes(vinculoId), [api, vinculoId]);
  const lerItens = useCallback(() => api.itensCompartilhados(vinculoId), [api, vinculoId]);
  const proprias = useConsulta(lerProprias);
  const itens = useConsulta(lerItens);
  const [selecao] = useState(() => new SelecaoDaLinha(
    (chave) => itemSumiu((cursor) => api.itensCompartilhados(vinculoId, cursor), chave)));
  const { escolha, revogados, aviso } = useSyncExternalStore(selecao.acompanhar, () => selecao.estado, () => selecao.estado);
  const { dados } = itens.estado;
  // O revogado sai da tela sem perder as páginas carregadas nem o que está aberto.
  const visiveis = {
    ...itens.estado,
    dados: dados && { ...dados, itens: dados.itens.filter((item) => !revogados.includes(`${item.tipo}/${item.id}`)) },
  };
  const marcados = escolhidos(juntarRegistros(proprias.estado.dados ?? [], visiveis.dados?.itens ?? []), escolha);
  const par = marcados.length === 2 ? porAntiguidade(marcados[0], marcados[1]) : null;

  return (
    <>
      {proprias.estado.dados && topo?.(proprias.estado.dados)}
      {aviso && <p className="aviso" role="status">{DEIXOU_DE_COMPARTILHAR} Ele saiu da lista.</p>}
      <ListaDaLinhaDoTempo proprias={proprias.estado} itens={visiveis} escolha={escolha}
        onEscolher={(chave) => selecao.alternar(marcados.map((registro) => registro.chave), chave)}
        onTentarProprias={() => void proprias.carregar()}
        onTentarItens={() => { selecao.relida(); void itens.carregar(); }}
        onMais={() => void itens.mais(async (atuais) => {
          const juntos = await juntarItens(atuais, (cursor) => api.itensCompartilhados(vinculoId, cursor));
          selecao.sucesso();
          return juntos;
        })}
        detalhe={(registro) => {
          if (registro.tipo === 'propria') return entradas(registro.avaliacao);
          const concedidas = registro.tipo === 'foto' ? [registro.item] : fotosConcedidas(registro);
          return (
            <>
              {registro.tipo === 'compartilhada' && compartilhada(registro.item, selecao)}
              {fotos && <FotosConcedidas fotos={fotos} vinculoId={vinculoId} itens={concedidas} revogacao={selecao} />}
            </>
          );
        }} />
      {par && (
        <SecaoDaComparacao key={`${vinculoId}/${par[0].chave}/${par[1].chave}`} onFechar={selecao.fecharComparacao}>
          <Comparacao api={api} fotos={fotos} vinculoId={vinculoId} par={par} revogacao={selecao} />
        </SecaoDaComparacao>
      )}
    </>
  );
}
