import type { Avaliacao, AvaliacaoCompartilhada, ItemCompartilhado, PaginaItensCompartilhados } from '@academia/contracts';
import { type ReactNode, useCallback, useState } from 'react';

import type { ApiDeAlunos } from '../../api/alunos';
import { linhasDaPessoa } from '../avaliacoes/AvaliacaoAberta';
import type { LeitorDeFotos } from '../avaliacoes/Comparacao';
import { lerConcedido, type Revogacao } from '../avaliacoes/compartilhado';
import { LinhaDoTempo } from '../avaliacoes/LinhaDoTempo';

import { type EstadoDaConsulta, useConsulta } from './consulta';
import { formatarDia, medidasDaAvaliacao, soAvaliacoes } from './formato';
import { Bloco, Situacao } from './Situacao';

/** `comPessoa`: sexo, nascimento e idade junto das medidas. Na lista das próprias, eles ficam em "Abrir". */
export function Medidas({ avaliacao, comPessoa = false }: { avaliacao: Avaliacao | AvaliacaoCompartilhada; comPessoa?: boolean }) {
  const linhas = [...medidasDaAvaliacao(avaliacao), ...(comPessoa ? linhasDaPessoa(avaliacao) : [])];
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

const AVISO_DE_CONSULTA =
  'Novas avaliações e correções suspensas: este vínculo está em modo de consulta porque o limite de alunos ativos foi reduzido.';

/** Entradas do personal; ausente = bloco só de leitura. */
export interface AcoesDeAvaliacao {
  /** Falso em modo de consulta: abre, mas não registra nem corrige. */
  podeEscrever: boolean;
  onNova: (anterior?: Avaliacao) => void;
  onAbrir: (avaliacao: Avaliacao) => void;
  onContinuar: (avaliacao: Avaliacao) => void;
  onCorrigir: (avaliacao: Avaliacao) => void;
}

/** De onde uma avaliação nova tira sexo e nascimento (a lista vem da mais recente). */
const anteriorDe = (avaliacoes: Avaliacao[]) => avaliacoes.find((item) => item.composicao?.sexo || item.composicao?.nascimento);

function EntradasDaAvaliacao({ avaliacao, acoes }: { avaliacao: Avaliacao; acoes: AcoesDeAvaliacao }) {
  const data = formatarDia(avaliacao.data);
  return (
    <div className="confirmar">
      <button type="button" className="discreto" aria-label={`Abrir a avaliação de ${data}`} onClick={() => acoes.onAbrir(avaliacao)}>Abrir</button>
      {acoes.podeEscrever && (avaliacao.publicadaEm ? (
        <button type="button" className="discreto" aria-label={`Corrigir a avaliação de ${data}`}
          onClick={() => acoes.onCorrigir(avaliacao)}>Corrigir</button>
      ) : (
        <button type="button" className="discreto" aria-label={`Continuar o rascunho de ${data}`}
          onClick={() => acoes.onContinuar(avaliacao)}>Continuar rascunho</button>
      ))}
    </div>
  );
}

export function AvaliacoesRegistradas({ estado, onTentar, acoes }: {
  estado: EstadoDaConsulta<Avaliacao[]>; onTentar: () => void; acoes?: AcoesDeAvaliacao;
}) {
  return (
    <>
      <h4>Registradas neste acompanhamento</h4>
      {acoes && !acoes.podeEscrever && (
        <p className="aviso">{AVISO_DE_CONSULTA}</p>
      )}
      <Situacao estado={estado} onTentar={onTentar}>
        {(avaliacoes) => (
          <>
            {acoes?.podeEscrever && (
              <button type="button" className="acao" onClick={() => acoes.onNova(anteriorDe(avaliacoes))}>Nova avaliação</button>
            )}
            {avaliacoes.length === 0 && <p className="vazio">Nenhuma avaliação registrada.</p>}
            <ul>
              {avaliacoes.map((avaliacao) => (
                <li key={avaliacao.id} className="linha linha-parada">
                  <span className="linha-nome">
                    Avaliação de {formatarDia(avaliacao.data)}{avaliacao.publicadaEm ? '' : ' · Rascunho'}
                  </span>
                  <Medidas avaliacao={avaliacao} />
                  {acoes && <EntradasDaAvaliacao avaliacao={avaliacao} acoes={acoes} />}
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

function ItemDeAvaliacao({ api, vinculoId, item, revogacao }: {
  api: ApiDeAlunos; vinculoId: string; item: ItemCompartilhado; revogacao: Revogacao;
}) {
  const [aberta, setAberta] = useState(false);
  const titulo = `avaliação compartilhada de ${item.data ? formatarDia(item.data) : 'data indisponível'}`;
  return (
    <>
      <button type="button" className="discreto" aria-expanded={aberta} aria-label={`${aberta ? 'Ocultar' : 'Ver'} ${titulo}`}
        onClick={() => setAberta(!aberta)}>
        {aberta ? 'Ocultar' : 'Ver'}
      </button>
      {aberta && <DetalheCompartilhado api={api} vinculoId={vinculoId} avaliacaoId={item.id} revogacao={revogacao} />}
    </>
  );
}

export function DetalheCompartilhado({ api, vinculoId, avaliacaoId, revogacao }: {
  api: ApiDeAlunos; vinculoId: string; avaliacaoId: string;
  /** Ausente na lista antiga, que não confere revogação. */
  revogacao?: Revogacao;
}) {
  const ler = useCallback(() => {
    const pedido = api.avaliacaoCompartilhada(vinculoId, avaliacaoId);
    return revogacao ? lerConcedido(pedido, `avaliacao/${avaliacaoId}`, revogacao) : pedido;
  }, [api, vinculoId, avaliacaoId, revogacao]);
  const { estado, carregar } = useConsulta(ler);
  return (
    <Situacao estado={estado} onTentar={() => void carregar()}>
      {(avaliacao) => <Medidas avaliacao={avaliacao} comPessoa />}
    </Situacao>
  );
}

export function BlocoAvaliacoes({ api, vinculoId, acoes, fotos }: {
  api: ApiDeAlunos; vinculoId: string; acoes?: AcoesDeAvaliacao; fotos?: LeitorDeFotos;
}) {
  return (
    <Bloco titulo="Avaliações e medidas">
      {acoes && !acoes.podeEscrever && <p className="aviso">{AVISO_DE_CONSULTA}</p>}
      <LinhaDoTempo api={api} vinculoId={vinculoId} fotos={fotos}
        topo={acoes?.podeEscrever ? (proprias) => (
          <button type="button" className="acao" onClick={() => acoes.onNova(anteriorDe(proprias))}>Nova avaliação</button>
        ) : undefined}
        entradas={(avaliacao) => acoes && <EntradasDaAvaliacao avaliacao={avaliacao} acoes={acoes} />}
        compartilhada={(item, revogacao) => <ItemDeAvaliacao api={api} vinculoId={vinculoId} item={item} revogacao={revogacao} />} />
    </Bloco>
  );
}
