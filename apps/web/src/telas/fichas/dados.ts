import type { DadosDaFicha, PrescricaoRecebida } from '@academia/contracts';

/** O que a ficha é e quando vale, como o personal digitou. Ausente = ele não mexeu; vazio = ele apagou. */
export interface DadosEmRascunho {
  objetivo?: string;
  vigenciaInicio?: string;
  vigenciaFim?: string;
}
export type CampoDeDados = keyof DadosEmRascunho;

export const MAXIMO_DO_OBJETIVO = 300;
const CAMPOS: CampoDeDados[] = ['objetivo', 'vigenciaInicio', 'vigenciaFim'];
/** Data pela metade: o navegador entrega o campo vazio, e publicar assim perderia o que foi digitado. */
export const DATA_INCOMPLETA = 'incompleta';

export const lerDataDaFicha = ({ value, validity }: { value: string; validity: { badInput: boolean } }): string =>
  (validity.badInput ? DATA_INCOMPLETA : value);

/** O navegador só entrega datas do calendário; falta recusar o ano digitado pela metade (`0020`), como a API. */
const dataValida = (data: string) => /^20\d{2}-\d{2}-\d{2}$/.test(data);

export function errosDosDados({ objetivo, vigenciaInicio, vigenciaFim }: DadosEmRascunho): Partial<Record<CampoDeDados, string>> {
  const erros: Partial<Record<CampoDeDados, string>> = {};
  if ((objetivo ?? '').trim().length > MAXIMO_DO_OBJETIVO) erros.objetivo = `O objetivo da ficha tem no máximo ${MAXIMO_DO_OBJETIVO} caracteres.`;
  if (vigenciaInicio && !dataValida(vigenciaInicio)) erros.vigenciaInicio = 'Início do período: preencha dia, mês e ano, ou apague o campo.';
  if (vigenciaFim && !dataValida(vigenciaFim)) erros.vigenciaFim = 'Fim do período: preencha dia, mês e ano, ou apague o campo.';
  else if (vigenciaInicio && vigenciaFim && !erros.vigenciaInicio && vigenciaFim < vigenciaInicio) {
    erros.vigenciaFim = 'O fim do período não pode ser antes do início.';
  }
  return erros;
}

export const dadosDaFichaPublicada = ({ objetivo, vigenciaInicio, vigenciaFim }: PrescricaoRecebida): DadosEmRascunho => ({
  ...(objetivo ? { objetivo } : {}), ...(vigenciaInicio ? { vigenciaInicio } : {}), ...(vigenciaFim ? { vigenciaFim } : {}),
});

/** O campo em que ninguém mexeu não vai; o apagado vai como `null`, que tira o valor da versão anterior. */
export function montarDados(rascunho: DadosEmRascunho): DadosDaFicha {
  return Object.fromEntries(CAMPOS.flatMap((campo) => {
    const valor = rascunho[campo];
    return valor === undefined ? [] : [[campo, valor.trim() || null]];
  }));
}
