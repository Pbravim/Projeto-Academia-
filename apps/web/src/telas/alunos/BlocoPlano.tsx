import type { PlanoPrescritoRecebido, PrescricaoRecebida } from '@academia/contracts';
import { useCallback } from 'react';

import type { ApiDeAlunos } from '../../api/alunos';

import { type EstadoDaConsulta, useConsulta } from './consulta';
import { DIAS, formatarData, linhaDeRecomendacao, OBJETIVOS, REGRAS } from './formato';
import { Bloco, Situacao } from './Situacao';

export function PlanosPublicados({ estado, onTentar }: { estado: EstadoDaConsulta<PlanoPrescritoRecebido[]>; onTentar: () => void }) {
  return (
    <>
      <h4>Plano publicado</h4>
      <Situacao estado={estado} onTentar={onTentar}>
        {(planos) => (
          <>
            {planos.length === 0 && <p className="vazio">Nenhum plano publicado para este vínculo.</p>}
            <ul>{planos.map((plano) => <Plano key={plano.id} plano={plano} />)}</ul>
          </>
        )}
      </Situacao>
    </>
  );
}

function Plano({ plano }: { plano: PlanoPrescritoRecebido }) {
  return (
    <li className="linha linha-parada">
      <span className="linha-nome">{plano.nome}</span>
      <span className="linha-apoio">Versão {plano.versao} · publicado em {formatarData(plano.publicadoEm)}</span>
      <details>
        <summary>Ver blocos</summary>
        <ul className="compacta">
          {plano.blocos.map((bloco, indice) => (
            <li key={indice}>
              {bloco.nome} · {OBJETIVOS[bloco.objetivo]} · {bloco.semanas === null ? 'sem fim' : `${bloco.semanas} sem.`} · {REGRAS[bloco.regra]}
              <br />
              {bloco.dias.filter((dia) => dia.prescricaoId).map((dia) =>
                `${DIAS[dia.dia]}: ${dia.nome ?? 'ficha'}${dia.indisponivel ? ' (indisponível)' : ''}`).join(' · ') || 'Sem fichas nos dias.'}
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

/** Montagem de fichas; ausente = bloco só de leitura. */
export interface AcoesDeFicha {
  onNova: () => void;
  onEditar: (ficha: PrescricaoRecebida) => void;
  temRascunho: (prescricaoId?: string) => boolean;
}

export function FichasPublicadas({ estado, onTentar, acoes }: {
  estado: EstadoDaConsulta<PrescricaoRecebida[]>; onTentar: () => void; acoes?: AcoesDeFicha;
}) {
  return (
    <>
      <h4>Fichas publicadas</h4>
      {acoes && (
        <>
          {acoes.temRascunho() && <p className="aviso">Há um rascunho de ficha nova guardado neste navegador.</p>}
          <button type="button" className="acao" onClick={acoes.onNova}>{acoes.temRascunho() ? 'Continuar rascunho' : 'Nova ficha'}</button>
        </>
      )}
      <Situacao estado={estado} onTentar={onTentar}>
        {(fichas) => (
          <>
            {fichas.length === 0 && <p className="vazio">Nenhuma ficha publicada para este vínculo.</p>}
            <ul>{fichas.map((ficha) => <Ficha key={ficha.id} ficha={ficha} acoes={acoes} />)}</ul>
          </>
        )}
      </Situacao>
    </>
  );
}

function Ficha({ ficha, acoes }: { ficha: PrescricaoRecebida; acoes?: AcoesDeFicha }) {
  const situacao = ficha.retiradaEm ? ' · Ficha retirada' : ficha.arquivada ? ' · Ficha arquivada' : '';
  return (
    <li className="linha linha-parada">
      <span className="linha-nome">{ficha.nome}</span>
      <span className="linha-apoio">Versão {ficha.versao} · publicada em {formatarData(ficha.publicadaEm)}{situacao}</span>
      <details>
        <summary>Ver exercícios</summary>
        <ul className="compacta">
          {ficha.exercicios.map((exercicio) => {
            const recomendacao = exercicio.recomendacao ? linhaDeRecomendacao(exercicio.recomendacao) : '';
            return (
              <li key={exercicio.id}>
                {exercicio.nome}{recomendacao && `: ${recomendacao}`}
                {exercicio.instrucoes && <><br />{exercicio.instrucoes}</>}
              </li>
            );
          })}
        </ul>
      </details>
      {acoes && !ficha.retiradaEm && (
        <>
          {acoes.temRascunho(ficha.id) && <span className="linha-apoio">Há uma edição não publicada guardada neste navegador.</span>}
          <button type="button" className="discreto" aria-label={`Editar a ficha ${ficha.nome}`} onClick={() => acoes.onEditar(ficha)}>
            {acoes.temRascunho(ficha.id) ? 'Continuar edição' : 'Editar ficha'}
          </button>
        </>
      )}
    </li>
  );
}

export function BlocoPlano({ api, vinculoId, acoes }: { api: ApiDeAlunos; vinculoId: string; acoes?: AcoesDeFicha }) {
  const lerPlanos = useCallback(() => api.planos(vinculoId), [api, vinculoId]);
  const lerFichas = useCallback(() => api.fichas(vinculoId), [api, vinculoId]);
  const planos = useConsulta(lerPlanos);
  const fichas = useConsulta(lerFichas);
  return (
    <Bloco titulo="Plano e fichas">
      <PlanosPublicados estado={planos.estado} onTentar={() => void planos.carregar()} />
      <FichasPublicadas estado={fichas.estado} onTentar={() => void fichas.carregar()} acoes={acoes} />
    </Bloco>
  );
}
