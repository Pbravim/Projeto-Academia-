/** O formulário de série no modo "passos" (− e +), em que o texto do campo é o que vale. Funções puras. */
import { parseDecimalInput } from '../../shared/utils/parseDecimalInput';

import { cargaEstaNoSeletor, KG_VALUES, kgToIndex } from './cargaValues';
import {
  type EstadoDoFormulario, type OpcoesDosPassos, passoDaCarga, passoDasReps, REPS_NO_SELETOR,
} from './estadoDoFormulario';
import { cargaParaCampo } from './valoresDoFormulario';

export type CampoDoPasso = 'carga' | 'reps' | 'repsSo';

const CARGA_TETO = 9999;

/** Carga como estava no modo seletor, já com o separador do idioma. */
function textoDaCarga(estado: EstadoDoFormulario, { locale, cargaOpcional }: OpcoesDosPassos): string {
  // A opcional já é texto, e vazio é "sem carga": o índice do seletor não vale para ela.
  if (cargaOpcional) return estado.cargaTexto;
  if (estado.cargaModo === 'carousel') return cargaParaCampo(KG_VALUES[estado.cargaIndice], locale);
  return locale === 'pt-BR' ? estado.cargaTexto.replace('.', ',') : estado.cargaTexto;
}

/** Abre o estado no modo "passos", com o que o seletor mostraria e gravaria. Não conta como mexido. */
export function paraPassos(estado: EstadoDoFormulario, opcoes: OpcoesDosPassos): EstadoDoFormulario {
  const atuais = estado.passos;
  if (atuais) {
    const iguais = atuais.locale === opcoes.locale && atuais.cargaOpcional === opcoes.cargaOpcional;
    return iguais ? estado : { ...estado, passos: opcoes };
  }
  return {
    ...estado,
    passos: opcoes,
    pediuDigitar: false,
    cargaTexto: textoDaCarga(estado, opcoes),
    cargaModo: 'text',
    repsTexto: estado.repsModo === 'carousel' ? String(estado.repsIndice + 1) : estado.repsTexto,
    repsModo: 'text',
  };
}

/** Volta ao seletor rolante; o que ele não tem continua digitado. */
export function paraSeletor(estado: EstadoDoFormulario): EstadoDoFormulario {
  if (!estado.passos) return estado;
  const carga = parseDecimalInput(estado.cargaTexto);
  const reps = Number(estado.repsTexto);
  const cabeCarga = cargaEstaNoSeletor(carga);
  const cabemReps = Number.isInteger(reps) && reps >= 1 && reps <= REPS_NO_SELETOR;
  const { passos: _passos, ...resto } = estado;
  return {
    ...resto,
    cargaModo: cabeCarga ? 'carousel' : 'text',
    cargaIndice: cabeCarga ? kgToIndex(carga) : estado.cargaIndice,
    repsModo: cabemReps ? 'carousel' : 'text',
    repsIndice: cabemReps ? reps - 1 : estado.repsIndice,
  };
}

function passoNaCarga(estado: EstadoDoFormulario, direcao: 1 | -1, opcoes: OpcoesDosPassos): EstadoDoFormulario {
  const carga = Math.min(CARGA_TETO, passoDaCarga(parseDecimalInput(estado.cargaTexto), direcao));
  return {
    ...estado,
    // Na carga opcional, zero é "sem carga": o campo fica vazio.
    cargaTexto: opcoes.cargaOpcional && carga === 0 ? '' : cargaParaCampo(carga, opcoes.locale),
    cargaMexida: true,
    cargaDigitada: { enviadaCom: null },
    cargaErro: null,
  };
}

/** O − e o + de um campo. Fora do modo "passos" não muda nada. */
export function aplicarPasso(estado: EstadoDoFormulario, campo: CampoDoPasso, direcao: 1 | -1): EstadoDoFormulario {
  if (!estado.passos) return estado;
  if (campo === 'carga') return passoNaCarga(estado, direcao, estado.passos);
  const chave = campo === 'reps' ? 'repsTexto' : 'repsSoTexto';
  return { ...estado, [chave]: String(passoDasReps(parseInt(estado[chave], 10), direcao)), repsMexidas: true };
}
