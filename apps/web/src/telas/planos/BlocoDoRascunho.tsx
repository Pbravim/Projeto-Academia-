import type { ObjetivoBlocoPrescrito, PrescricaoRecebida, RegraBlocoPrescrito } from '@academia/contracts';

import { DIAS, OBJETIVOS, REGRAS } from '../alunos/formato';

import {
  alterarBloco, type BlocoEmRascunho, DIAS_DA_SEMANA, escolherFicha, moverBloco, type RascunhoDoPlano, removerBloco,
} from './rascunho';
import { fichasDisponiveis } from './publicacao';

export function BlocoDoRascunho({ bloco, indice, total, fichas, bloqueado, onAlterar }: {
  bloco: BlocoEmRascunho;
  indice: number;
  total: number;
  /** Todas as fichas do vínculo; `null` enquanto carregam. */
  fichas: PrescricaoRecebida[] | null;
  bloqueado: boolean;
  onAlterar: (mudanca: (atual: RascunhoDoPlano) => RascunhoDoPlano) => void;
}) {
  const rotulo = `Bloco ${indice + 1}`;
  const id = (nome: string) => `plano-${bloco.chave}-${nome}`;
  const opcoes = fichasDisponiveis(fichas ?? []);
  return (
    <li className="linha linha-parada">
      <fieldset className="exercicio" disabled={bloqueado}>
        <legend className="linha-nome">{rotulo}</legend>
        <div className="numeros">
          <div className="numero">
            <label htmlFor={id('nome')}>Nome do bloco</label>
            <input id={id('nome')} value={bloco.nome} maxLength={120}
              onChange={(evento) => onAlterar((atual) => alterarBloco(atual, bloco.chave, { nome: evento.target.value }))} />
          </div>
          <div className="numero">
            <label htmlFor={id('objetivo')}>Objetivo</label>
            <select id={id('objetivo')} value={bloco.objetivo}
              onChange={(evento) => onAlterar((atual) => alterarBloco(atual, bloco.chave, { objetivo: evento.target.value as ObjetivoBlocoPrescrito }))}>
              {Object.entries(OBJETIVOS).map(([valor, nome]) => <option key={valor} value={valor}>{nome}</option>)}
            </select>
          </div>
          <div className="numero">
            <label htmlFor={id('semanas')}>Semanas (vazio = sem fim)</label>
            <input id={id('semanas')} inputMode="numeric" value={bloco.semanas}
              onChange={(evento) => onAlterar((atual) => alterarBloco(atual, bloco.chave, { semanas: evento.target.value }))} />
          </div>
          <div className="numero">
            <label htmlFor={id('regra')}>Progressão</label>
            <select id={id('regra')} value={bloco.regra}
              onChange={(evento) => onAlterar((atual) => alterarBloco(atual, bloco.chave, { regra: evento.target.value as RegraBlocoPrescrito }))}>
              {Object.entries(REGRAS).map(([valor, nome]) => <option key={valor} value={valor}>{nome}</option>)}
            </select>
          </div>
        </div>
        <p className="linha-apoio">Semana modelo</p>
        <div className="numeros">
          {DIAS_DA_SEMANA.map((dia) => {
            const escolhida = bloco.dias[dia];
            const fora = escolhida && !opcoes.some((ficha) => ficha.id === escolhida);
            const nomeFora = fichas?.find((ficha) => ficha.id === escolhida)?.nome;
            return (
              <div key={dia} className="numero">
                <label htmlFor={id(dia)}>{DIAS[dia]}</label>
                <select id={id(dia)} value={escolhida ?? ''} aria-label={`${rotulo}, ${DIAS[dia]}`} aria-invalid={Boolean(fora && fichas)}
                  onChange={(evento) => onAlterar((atual) => escolherFicha(atual, bloco.chave, dia, evento.target.value || null))}>
                  <option value="">Descanso</option>
                  {fora && (
                    <option value={escolhida}>{fichas ? `${nomeFora ?? 'Ficha'} (indisponível)` : 'Carregando…'}</option>
                  )}
                  {opcoes.map((ficha) => <option key={ficha.id} value={ficha.id}>{ficha.nome}</option>)}
                </select>
              </div>
            );
          })}
        </div>
        <div className="confirmar">
          <button type="button" className="discreto" aria-label={`Mover o ${rotulo} para cima`} disabled={indice === 0}
            onClick={() => onAlterar((atual) => moverBloco(atual, bloco.chave, -1))}>↑ Subir</button>
          <button type="button" className="discreto" aria-label={`Mover o ${rotulo} para baixo`} disabled={indice === total - 1}
            onClick={() => onAlterar((atual) => moverBloco(atual, bloco.chave, 1))}>↓ Descer</button>
          <button type="button" className="discreto" aria-label={`Remover o ${rotulo}`} disabled={total === 1}
            onClick={() => onAlterar((atual) => removerBloco(atual, bloco.chave))}>Remover</button>
        </div>
      </fieldset>
    </li>
  );
}
