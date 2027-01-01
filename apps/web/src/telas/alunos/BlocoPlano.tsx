import type { PlanoPrescritoRecebido, PrescricaoRecebida } from '@academia/contracts';
import { useCallback } from 'react';

import type { ApiDeAlunos } from '../../api/alunos';

import { fichasDisponiveis } from '../planos/publicacao';

import { type EstadoDaConsulta, useConsulta } from './consulta';
import { DIAS, formatarData, linhaDeRecomendacao, OBJETIVOS, periodoDaFicha, REGRAS } from './formato';
import { Bloco, Situacao } from './Situacao';

/** Montagem de planos; ausente = bloco só de leitura. */
export interface AcoesDePlano {
  onNovo: () => void;
  onEditar: (plano: PlanoPrescritoRecebido) => void;
  temRascunho: (planoId?: string) => boolean;
}

export function PlanosPublicados({ estado, onTentar, acoes, fichas }: {
  estado: EstadoDaConsulta<PlanoPrescritoRecebido[]>;
  onTentar: () => void;
  acoes?: AcoesDePlano;
  /** Fichas do vínculo: sem nenhuma disponível não há o que pôr num plano novo. */
  fichas?: EstadoDaConsulta<PrescricaoRecebida[]>;
}) {
  return (
    <>
      <h4>Plano publicado</h4>
      {acoes && <NovoPlano acoes={acoes} fichas={fichas} />}
      <Situacao estado={estado} onTentar={onTentar}>
        {(planos) => (
          <>
            {planos.length === 0 && <p className="vazio">Nenhum plano publicado para este vínculo.</p>}
            <ul>{planos.map((plano) => <Plano key={plano.id} plano={plano} acoes={acoes} />)}</ul>
          </>
        )}
      </Situacao>
    </>
  );
}

function NovoPlano({ acoes, fichas }: { acoes: AcoesDePlano; fichas?: EstadoDaConsulta<PrescricaoRecebida[]> }) {
  const rascunho = acoes.temRascunho();
  const dados = fichas?.dados;
  // O rascunho guardado continua acessível mesmo que as fichas tenham saído.
  const liberado = rascunho || Boolean(dados && fichasDisponiveis(dados).length);
  return (
    <>
      {rascunho && <p className="aviso">Há um rascunho de plano novo guardado neste navegador.</p>}
      {!liberado && dados && <p className="aviso">Publique pelo menos uma ficha para este aluno antes de montar o plano.</p>}
      {!liberado && !dados && fichas?.falha && <p className="vazio">Para montar um plano é preciso consultar as fichas: tente de novo abaixo.</p>}
      {liberado && (
        <button type="button" className="acao" onClick={acoes.onNovo}>{rascunho ? 'Continuar rascunho do plano' : 'Novo plano'}</button>
      )}
    </>
  );
}

function Plano({ plano, acoes }: { plano: PlanoPrescritoRecebido; acoes?: AcoesDePlano }) {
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
      {acoes && (
        <>
          {acoes.temRascunho(plano.id) && <span className="linha-apoio">Há uma edição não publicada guardada neste navegador.</span>}
          <button type="button" className="discreto" aria-label={`Editar o plano ${plano.nome}`} onClick={() => acoes.onEditar(plano)}>
            {acoes.temRascunho(plano.id) ? 'Continuar edição' : 'Editar plano'}
          </button>
        </>
      )}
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
  const periodo = periodoDaFicha(ficha);
  const situacao = ficha.retiradaEm ? ' · Ficha retirada' : ficha.arquivada ? ' · Ficha arquivada' : '';
  return (
    <li className="linha linha-parada">
      <span className="linha-nome">{ficha.nome}</span>
      <span className="linha-apoio">Versão {ficha.versao} · publicada em {formatarData(ficha.publicadaEm)}{situacao}</span>
      {ficha.objetivo && <span className="texto-livre">Para que serve: {ficha.objetivo}</span>}
      {periodo && <span className="linha-apoio">{periodo}</span>}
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

export function BlocoPlano({ api, vinculoId, acoes, acoesDePlano }: {
  api: ApiDeAlunos; vinculoId: string; acoes?: AcoesDeFicha; acoesDePlano?: AcoesDePlano;
}) {
  const lerPlanos = useCallback(() => api.planos(vinculoId), [api, vinculoId]);
  const lerFichas = useCallback(() => api.fichas(vinculoId), [api, vinculoId]);
  const planos = useConsulta(lerPlanos);
  const fichas = useConsulta(lerFichas);
  return (
    <Bloco titulo="Plano e fichas">
      <PlanosPublicados estado={planos.estado} onTentar={() => void planos.carregar()} acoes={acoesDePlano} fichas={fichas.estado} />
      <FichasPublicadas estado={fichas.estado} onTentar={() => void fichas.carregar()} acoes={acoes} />
    </Bloco>
  );
}
