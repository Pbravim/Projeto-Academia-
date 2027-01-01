import type { DadosDaFicha, PrescricaoRecebida } from '@academia/contracts';

import type { AppLocale } from '../shared/i18n';

/** Objetivo e período como o personal digitou. Ausente = ele não mexeu; vazio = ele apagou. */
export interface DadosEmEdicao {
  objetivo?: string;
  vigenciaInicio?: string;
  vigenciaFim?: string;
}
type CampoDeData = 'vigenciaInicio' | 'vigenciaFim';

export const MAXIMO_DO_OBJETIVO = 300;
const doisDigitos = (valor: string) => [valor.slice(0, 2), valor.slice(2, 4), valor.slice(4)];

/** Partes separadas por barras, mesmo que falte um dígito em alguma. */
const DATA_EM_CORRECAO = /^\d{0,2}\/(\d{1,2}|\d{0,2}\/\d{1,4})$/;

/**
 * Só números, com as barras nos lugares. Quem corrige um dígito no meio tem o texto mantido: reescrevê-lo
 * passaria dígitos de uma parte para outra e levaria o cursor para o fim.
 */
export const mascararData = (texto: string) => DATA_EM_CORRECAO.test(texto) ? texto
  : doisDigitos(texto.replace(/\D/g, '').slice(0, 8)).filter(Boolean).join('/');

/** `DD/MM/AAAA` (ou `MM/DD/YYYY` em inglês) → `AAAA-MM-DD`; `null` se não for uma data do calendário neste século. */
function dataIso(texto: string, locale: AppLocale) {
  const partes = /^(\d{2})\/(\d{2})\/(20\d{2})$/.exec(texto);
  if (!partes) return null;
  const [dia, mes] = locale === 'pt-BR' ? [partes[1], partes[2]] : [partes[2], partes[1]];
  const iso = `${partes[3]}-${mes}-${dia}`;
  const data = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(data.getTime()) && data.toISOString().startsWith(iso) ? iso : null;
}

function dataDigitada(iso: string, locale: AppLocale) {
  const [ano, mes, dia] = iso.slice(0, 10).split('-');
  return (locale === 'pt-BR' ? [dia, mes, ano] : [mes, dia, ano]).join('/');
}

export function dadosParaEditar({ objetivo, vigenciaInicio, vigenciaFim }: Partial<PrescricaoRecebida>, locale: AppLocale): DadosEmEdicao {
  return {
    ...(objetivo ? { objetivo } : {}),
    ...(vigenciaInicio ? { vigenciaInicio: dataDigitada(vigenciaInicio, locale) } : {}),
    ...(vigenciaFim ? { vigenciaFim: dataDigitada(vigenciaFim, locale) } : {}),
  };
}

export function errosDosDados(dados: DadosEmEdicao, locale: AppLocale): Partial<Record<CampoDeData, 'data' | 'ordem'>> {
  const inicio = dados.vigenciaInicio ? dataIso(dados.vigenciaInicio, locale) : undefined;
  const fim = dados.vigenciaFim ? dataIso(dados.vigenciaFim, locale) : undefined;
  return {
    ...(inicio === null ? { vigenciaInicio: 'data' } : {}),
    ...(fim === null ? { vigenciaFim: 'data' } : inicio && fim && fim < inicio ? { vigenciaFim: 'ordem' } : {}),
  };
}

/** O que vai à API: o campo apagado vai como `null`, que tira o valor da versão anterior. `null` = há erro a corrigir. */
export function lerDados(dados: DadosEmEdicao, locale: AppLocale): DadosDaFicha | null {
  if (Object.keys(errosDosDados(dados, locale)).length) return null;
  const { objetivo, vigenciaInicio, vigenciaFim } = dados;
  return {
    ...(objetivo === undefined ? {} : { objetivo: objetivo.trim() || null }),
    ...(vigenciaInicio === undefined ? {} : { vigenciaInicio: vigenciaInicio ? dataIso(vigenciaInicio, locale) : null }),
    ...(vigenciaFim === undefined ? {} : { vigenciaFim: vigenciaFim ? dataIso(vigenciaFim, locale) : null }),
  };
}

/** Apagar o que a ficha publicada não tem não muda nada: o campo não vai, e um servidor antigo aceita o pedido. */
export const semApagarOVazio = (dados: DadosDaFicha, ficha?: PrescricaoRecebida): DadosDaFicha =>
  Object.fromEntries(Object.entries(dados).filter(([campo, valor]) => valor !== null || ficha?.[campo as keyof DadosDaFicha]));
