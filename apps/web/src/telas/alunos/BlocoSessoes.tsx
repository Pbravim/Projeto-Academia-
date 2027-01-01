import type { PaginaSessoesCompartilhadas, SessaoCompartilhada } from '@academia/contracts';
import { useCallback, useState } from 'react';

import type { ApiDeAlunos } from '../../api/alunos';

import { type EstadoDaConsulta, useConsulta } from './consulta';
import { formatarDataHora, formatarDia, juntarSessoes, linhaDeRegistro } from './formato';
import { Bloco, Situacao } from './Situacao';

export const SESSOES_POR_VEZ = 10;

export function ConteudoSessoes({ estado, visiveis, onTentar, onMais }: {
  estado: EstadoDaConsulta<PaginaSessoesCompartilhadas>; visiveis: number; onTentar: () => void; onMais: () => void;
}) {
  return (
    <Bloco titulo="Sessões recentes">
      <Situacao estado={estado} onTentar={onTentar}>
        {({ autorizado, periodo, retorno, sessoes, proximoCursor }) => {
          if (!autorizado) return <p className="vazio">O aluno não compartilhou sessões neste vínculo.</p>;
          return (
            <>
              {periodo && !periodo.revogadoEm && (
                <p className="apoio">Período autorizado: {formatarDia(periodo.inicio)} a {formatarDia(periodo.fim)} · {periodo.fuso}</p>
              )}
              {retorno && !retorno.revogadoEm && (
                <p className="apoio">Sessões de acompanhamentos anteriores autorizadas no aceite: {retorno.quantidade}</p>
              )}
              {sessoes.length === 0 && <p className="vazio">Nenhuma sessão concluída no período.</p>}
              <ul>{sessoes.slice(0, visiveis).map((sessao) => <Sessao key={sessao.id} sessao={sessao} />)}</ul>
              {(sessoes.length > visiveis || proximoCursor) && <button type="button" className="discreto" onClick={onMais}>Carregar mais</button>}
            </>
          );
        }}
      </Situacao>
    </Bloco>
  );
}

function Sessao({ sessao }: { sessao: SessaoCompartilhada }) {
  return (
    <li className="linha linha-parada">
      <span className="linha-nome">Ficha: {sessao.nomeFicha}</span>
      <span className="linha-apoio">Concluída em {formatarDataHora(sessao.concluidaEm)}</span>
      <details>
        <summary>Ver exercícios</summary>
        <ul className="compacta">
          {sessao.exercicios.map((exercicio) => {
            const series = sessao.registros.filter((r) => r.exercicioId === exercicio.exercicioId).map(linhaDeRegistro);
            return <li key={exercicio.exercicioId}>{exercicio.nome}: {series.join('; ') || 'sem registro'}</li>;
          })}
        </ul>
      </details>
    </li>
  );
}

export function BlocoSessoes({ api, vinculoId }: { api: ApiDeAlunos; vinculoId: string }) {
  const ler = useCallback(() => api.sessoesRecentes(vinculoId), [api, vinculoId]);
  const { estado, carregar, mais } = useConsulta(ler);
  const [visiveis, setVisiveis] = useState(SESSOES_POR_VEZ);
  return (
    <ConteudoSessoes estado={estado} visiveis={visiveis} onTentar={() => void carregar()}
      onMais={() => {
        // Mostra mais das já lidas; quando elas acabam, pede a página seguinte ao servidor.
        const lidas = estado.dados?.sessoes.length ?? 0;
        if (visiveis + SESSOES_POR_VEZ > lidas) void mais((atuais) => juntarSessoes(atuais, (cursor) => api.sessoesRecentes(vinculoId, cursor)));
        setVisiveis((atual) => atual + SESSOES_POR_VEZ);
      }} />
  );
}
