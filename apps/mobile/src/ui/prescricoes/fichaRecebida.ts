import type { PrescricaoRecebida } from '@academia/contracts';

import type { DetalheLocalDaFicha } from '../../infrastructure/prescricoes/PrescricoesOffline';
import { muscleGroupsLabel } from '../exercises/muscleGroupLabel';
import type { AppLocale } from '../shared/i18n';
import { formatFullDate, formatShortDate } from '../shared/i18n/formatters';

import type { prescricaoText } from './prescricaoText';

type Texto = (typeof prescricaoText)[AppLocale];

/** Campos que a API ainda não manda: a tela já os mostra quando chegarem. */
export type FichaRecebida = PrescricaoRecebida & {
  /** Para que serve a ficha, nas palavras do personal. */
  objetivo?: string;
  /** Período da ficha, em datas `AAAA-MM-DD`. */
  vigenciaInicio?: string;
  vigenciaFim?: string;
};

/** A novidade que o aluno ainda não abriu. */
export const novidadeDaFicha = (ficha: PrescricaoRecebida, texto: Texto) =>
  ficha.retiradaEm ? texto.fichaRetirada : ficha.versao > 1 ? texto.fichaAtualizada : texto.fichaNova;

export function seloDaFicha(ficha: PrescricaoRecebida, naoLida: boolean, texto: Texto) {
  if (ficha.arquivada && !ficha.retiradaEm) return texto.fichaArquivada;
  return naoLida || ficha.retiradaEm ? novidadeDaFicha(ficha, texto) : '';
}

/** Meio-dia local: a data sem hora não muda de dia com o fuso do aparelho. */
function dataSemHora(valor: string | undefined) {
  const data = valor ? new Date(`${valor.slice(0, 10)}T12:00:00`) : null;
  return data && !Number.isNaN(data.getTime()) ? data : null;
}

export function periodoDaFicha({ vigenciaInicio, vigenciaFim }: FichaRecebida, locale: AppLocale, texto: Texto, hoje = new Date()) {
  const inicio = dataSemHora(vigenciaInicio);
  const fim = dataSemHora(vigenciaFim);
  // O ano só aparece quando faz falta: o período sai do ano atual.
  const noAno = [inicio, fim].every((data) => !data || data.getFullYear() === hoje.getFullYear());
  const escrever = (data: Date) => noAno ? formatShortDate(data, locale) : formatFullDate(data, locale);
  if (inicio && fim) return texto.periodo.replace('{inicio}', escrever(inicio)).replace('{fim}', escrever(fim));
  if (inicio) return texto.periodoDesde.replace('{inicio}', escrever(inicio));
  return fim ? texto.periodoAte.replace('{fim}', escrever(fim)) : '';
}

const contar = (quantidade: number, [um, varios]: readonly string[]) => `${quantidade} ${quantidade === 1 ? um : varios}`;

/** "Peito, Tríceps · 6 exercícios · 18 séries". As séries só entram quando todos os exercícios as têm. */
export function resumoDaFicha({ exercicios }: PrescricaoRecebida, grupos: string[], locale: AppLocale, texto: Texto) {
  const series = exercicios.map(({ recomendacao }) => recomendacao?.series ?? 0);
  return [
    muscleGroupsLabel(grupos.slice(0, 3), locale),
    contar(exercicios.length, texto.contagemExercicios),
    series.length && series.every(Boolean) ? contar(series.reduce((total, n) => total + n, 0), texto.contagemSeries) : '',
  ].filter(Boolean).join(' · ');
}

export const envioDaFicha = ({ publicadaEm, versao, autor }: PrescricaoRecebida, locale: AppLocale, texto: Texto) =>
  [(versao > 1 ? texto.atualizadaEm : texto.enviadaEm).replace('{data}', formatFullDate(publicadaEm, locale)),
    autor.nome ? `${texto.enviadaPor} ${autor.nome}` : ''].filter(Boolean).join(' ');

export function usoDaFicha(local: DetalheLocalDaFicha | undefined, locale: AppLocale, texto: Texto) {
  return [
    local?.ultimoTreino ? texto.ultimoTreino.replace('{data}', formatFullDate(local.ultimoTreino, locale)) : '',
    local?.noPlano ? texto.noSeuPlano : '',
  ].filter(Boolean).join(' · ');
}
