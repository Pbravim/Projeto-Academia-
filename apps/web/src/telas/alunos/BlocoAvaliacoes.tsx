import type { Avaliacao, AvaliacaoCompartilhada, ItemCompartilhado, PaginaItensCompartilhados } from '@academia/contracts';
import { type ReactNode, useCallback, useState } from 'react';

import type { ApiDeAlunos } from '../../api/alunos';

import { type EstadoDaConsulta, useConsulta } from './consulta';
import { formatarDia, juntarItens, medidasDaAvaliacao, soAvaliacoes } from './formato';
import { Bloco, Situacao } from './Situacao';

export function Medidas({ avaliacao }: { avaliacao: Avaliacao | AvaliacaoCompartilhada }) {
  const linhas = medidasDaAvaliacao(avaliacao);
  if (linhas.length === 0) return <p className="vazio">Nenhuma medida registrada nesta avaliação.</p>;
  return (
    <dl className="dados">
      {linhas.map((linha, indice) => (
        <div key={indice}>
          <dt>{linha.nome}</dt>
          <dd>{linha.valor}</dd>
        </div>
      ))}
    </dl>
  );
}

export function AvaliacoesRegistradas({ estado, onTentar }: { estado: EstadoDaConsulta<Avaliacao[]>; onTentar: () => void }) {
  return (
    <>
      <h4>Registradas neste acompanhamento</h4>
      <Situacao estado={estado} onTentar={onTentar}>
        {(avaliacoes) => (
          <>
            {avaliacoes.length === 0 && <p className="vazio">Nenhuma avaliação registrada.</p>}
            <ul>
              {avaliacoes.map((avaliacao) => (
                <li key={avaliacao.id} className="linha linha-parada">
                  <span className="linha-nome">
                    Avaliação de {formatarDia(avaliacao.data)}{avaliacao.publicadaEm ? '' : ' · Rascunho'}
                  </span>
                  <Medidas avaliacao={avaliacao} />
                </li>
              ))}
            </ul>
          </>
        )}
      </Situacao>
    </>
  );
}

export function AvaliacoesCompartilhadas({ estado, onTentar, onMais, detalhe }: {
  estado: EstadoDaConsulta<PaginaItensCompartilhados>;
  onTentar: () => void;
  onMais: () => void;
  detalhe: (item: ItemCompartilhado) => ReactNode;
}) {
  return (
    <>
      <h4>Compartilhadas pelo aluno</h4>
      {/* Com páginas já na tela, tentar de novo pede a página seguinte, sem perder o que veio. */}
      <Situacao estado={estado} onTentar={estado.dados ? onMais : onTentar}>
        {({ itens, proximoCursor }) => {
          const avaliacoes = soAvaliacoes(itens);
          return (
            <>
              {avaliacoes.length === 0 && (
                <p className="vazio">
                  {proximoCursor ? 'Nenhuma avaliação até aqui.' : 'O aluno não compartilhou avaliações neste vínculo.'}
                </p>
              )}
              <ul>{avaliacoes.map((item) => <li key={item.id} className="linha linha-parada">{detalhe(item)}</li>)}</ul>
              {proximoCursor && !estado.falha && (
                <button type="button" className="discreto" disabled={estado.carregando} onClick={onMais}>Carregar mais</button>
              )}
            </>
          );
        }}
      </Situacao>
    </>
  );
}

function ItemDeAvaliacao({ api, vinculoId, item }: { api: ApiDeAlunos; vinculoId: string; item: ItemCompartilhado }) {
  const [aberta, setAberta] = useState(false);
  const titulo = `Avaliação de ${item.data ? formatarDia(item.data) : 'data indisponível'} · revisão ${item.revisao}`;
  return (
    <>
      <span className="linha-nome">{titulo}</span>
      <button type="button" className="discreto" aria-expanded={aberta} aria-label={`${aberta ? 'Ocultar' : 'Ver'} ${titulo}`}
        onClick={() => setAberta(!aberta)}>
        {aberta ? 'Ocultar' : 'Ver'}
      </button>
      {aberta && <DetalheCompartilhado api={api} vinculoId={vinculoId} avaliacaoId={item.id} />}
    </>
  );
}

function DetalheCompartilhado({ api, vinculoId, avaliacaoId }: { api: ApiDeAlunos; vinculoId: string; avaliacaoId: string }) {
  const ler = useCallback(() => api.avaliacaoCompartilhada(vinculoId, avaliacaoId), [api, vinculoId, avaliacaoId]);
  const { estado, carregar } = useConsulta(ler);
  return (
    <Situacao estado={estado} onTentar={() => void carregar()}>
      {(avaliacao) => <Medidas avaliacao={avaliacao} />}
    </Situacao>
  );
}

export function BlocoAvaliacoes({ api, vinculoId }: { api: ApiDeAlunos; vinculoId: string }) {
  const lerProprias = useCallback(() => api.avaliacoes(vinculoId), [api, vinculoId]);
  const lerItens = useCallback(() => api.itensCompartilhados(vinculoId), [api, vinculoId]);
  const proprias = useConsulta(lerProprias);
  const itens = useConsulta(lerItens);
  return (
    <Bloco titulo="Avaliações e medidas">
      <AvaliacoesRegistradas estado={proprias.estado} onTentar={() => void proprias.carregar()} />
      <AvaliacoesCompartilhadas estado={itens.estado} onTentar={() => void itens.carregar()}
        onMais={() => void itens.mais((atuais) => juntarItens(atuais, (cursor) => api.itensCompartilhados(vinculoId, cursor)))}
        detalhe={(item) => <ItemDeAvaliacao api={api} vinculoId={vinculoId} item={item} />} />
    </Bloco>
  );
}
