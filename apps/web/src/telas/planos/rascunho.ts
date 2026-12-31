import type {
  ConteudoPlanoPrescrito, DiaDaSemana, ObjetivoBlocoPrescrito, PlanoPrescritoRecebido, RegraBlocoPrescrito,
} from '@academia/contracts';

import { DIAS, OBJETIVOS, REGRAS } from '../alunos/formato';

/** Limites declarados no DTO da API. */
export const MAXIMO_BLOCOS = 20;
export const MAXIMO_SEMANAS = 52;

export const DIAS_DA_SEMANA = Object.keys(DIAS) as DiaDaSemana[];

export interface BlocoEmRascunho {
  /** Só para a tela (chave de lista); não vai para o servidor. */
  chave: string;
  nome: string;
  objetivo: ObjetivoBlocoPrescrito;
  /** Como digitado; vazio = sem fim. */
  semanas: string;
  regra: RegraBlocoPrescrito;
  /** Identificador da ficha de cada dia; `null` é descanso. */
  dias: Record<DiaDaSemana, string | null>;
}

export interface RascunhoDoPlano {
  nome: string;
  blocos: BlocoEmRascunho[];
  versaoBase?: number;
  tentativaId?: string;
  falha?: string;
}

const diasLivres = () => Object.fromEntries(DIAS_DA_SEMANA.map((dia) => [dia, null])) as BlocoEmRascunho['dias'];

function proximaChave(blocos: readonly BlocoEmRascunho[]): string {
  return `b${Math.max(0, ...blocos.map((bloco) => Number(bloco.chave.slice(1)) || 0)) + 1}`;
}

/** Mesmos valores iniciais do aplicativo. */
function blocoNovo(blocos: readonly BlocoEmRascunho[]): BlocoEmRascunho {
  return { chave: proximaChave(blocos), nome: `Bloco ${blocos.length + 1}`, objetivo: 'livre', semanas: '4', regra: 'livre', dias: diasLivres() };
}

export const planoVazio = (): RascunhoDoPlano => ({ nome: '', blocos: [blocoNovo([])] });

/** O plano publicado de volta ao editor, inclusive o dia cuja ficha saiu do ar: quem troca é o personal. */
export function rascunhoDoPlano(plano: PlanoPrescritoRecebido): RascunhoDoPlano {
  return {
    nome: plano.nome,
    versaoBase: plano.versao,
    blocos: plano.blocos.map((bloco, indice) => ({
      chave: `b${indice + 1}`,
      nome: bloco.nome,
      objetivo: bloco.objetivo,
      semanas: bloco.semanas === null ? '' : String(bloco.semanas),
      regra: bloco.regra,
      dias: { ...diasLivres(), ...Object.fromEntries(bloco.dias.map(({ dia, prescricaoId }) => [dia, prescricaoId])) },
    })),
  };
}

export function adicionarBloco(plano: RascunhoDoPlano): RascunhoDoPlano {
  return plano.blocos.length >= MAXIMO_BLOCOS ? plano : { ...plano, blocos: [...plano.blocos, blocoNovo(plano.blocos)] };
}

/** O plano tem sempre pelo menos um bloco. */
export function removerBloco(plano: RascunhoDoPlano, chave: string): RascunhoDoPlano {
  return plano.blocos.length <= 1 ? plano : { ...plano, blocos: plano.blocos.filter((bloco) => bloco.chave !== chave) };
}

/** Troca blocos inteiros de lugar: o conteúdo de cada um não muda. */
export function moverBloco(plano: RascunhoDoPlano, chave: string, passo: -1 | 1): RascunhoDoPlano {
  const de = plano.blocos.findIndex((bloco) => bloco.chave === chave);
  const para = de + passo;
  if (de < 0 || para < 0 || para >= plano.blocos.length) return plano;
  const blocos = [...plano.blocos];
  [blocos[de], blocos[para]] = [blocos[para], blocos[de]];
  return { ...plano, blocos };
}

export function alterarBloco(
  plano: RascunhoDoPlano, chave: string, mudanca: Partial<Pick<BlocoEmRascunho, 'nome' | 'objetivo' | 'semanas' | 'regra'>>,
): RascunhoDoPlano {
  return { ...plano, blocos: plano.blocos.map((bloco) => (bloco.chave === chave ? { ...bloco, ...mudanca } : bloco)) };
}

export function escolherFicha(plano: RascunhoDoPlano, chave: string, dia: DiaDaSemana, prescricaoId: string | null): RascunhoDoPlano {
  return {
    ...plano,
    blocos: plano.blocos.map((bloco) => (bloco.chave === chave ? { ...bloco, dias: { ...bloco.dias, [dia]: prescricaoId } } : bloco)),
  };
}

/** `null` = sem fim; `undefined` = não é uma duração dentro dos limites. */
function lerSemanas(texto: string): number | null | undefined {
  const valor = texto.trim();
  if (!valor) return null;
  const semanas = Number(valor);
  return /^\d+$/.test(valor) && semanas >= 1 && semanas <= MAXIMO_SEMANAS ? semanas : undefined;
}

/** Total do plano; `null` quando um bloco não tem fim ou tem duração inválida. */
export function totalDeSemanas(blocos: readonly BlocoEmRascunho[]): number | null {
  return blocos.reduce<number | null>((total, bloco) => {
    const semanas = lerSemanas(bloco.semanas);
    return total === null || semanas === null || semanas === undefined ? null : total + semanas;
  }, 0);
}

/**
 * O formato dos campos e duas regras cuja recusa da API não diz onde está o problema: bloco sem fim
 * fora do último lugar e dia com ficha indisponível. `disponiveis` é `null` enquanto as fichas do
 * vínculo não chegaram.
 */
export function errosDoPlano({ nome, blocos }: RascunhoDoPlano, disponiveis: readonly string[] | null): string[] {
  const erros: string[] = [];
  if (!nome.trim()) erros.push('Dê um nome ao plano.');
  if (nome.trim().length > 120) erros.push('O nome do plano tem no máximo 120 caracteres.');
  if (!blocos.length || blocos.length > MAXIMO_BLOCOS) erros.push(`O plano tem de 1 a ${MAXIMO_BLOCOS} blocos.`);
  blocos.forEach((bloco, indice) => {
    const onde = `Bloco ${indice + 1}`;
    if (!bloco.nome.trim()) erros.push(`${onde}: dê um nome ao bloco.`);
    if (bloco.nome.trim().length > 120) erros.push(`${onde}: o nome tem no máximo 120 caracteres.`);
    const semanas = lerSemanas(bloco.semanas);
    if (semanas === undefined) erros.push(`${onde}: a duração é um número inteiro de 1 a ${MAXIMO_SEMANAS} semanas, ou vazia.`);
    if (semanas === null && indice < blocos.length - 1) erros.push(`${onde}: só o último bloco pode ficar sem duração.`);
    for (const dia of DIAS_DA_SEMANA) {
      const ficha = bloco.dias[dia];
      if (ficha && disponiveis && !disponiveis.includes(ficha)) {
        erros.push(`${onde}, ${DIAS[dia]}: a ficha escolhida não está mais disponível. Escolha outra ou marque descanso.`);
      }
    }
  });
  if (!disponiveis) erros.push('Aguarde a lista de fichas do aluno.');
  return erros;
}

/** O corpo enviado à API. Chame só quando `errosDoPlano` não apontar nada. */
export function montarPlano({ nome, blocos }: RascunhoDoPlano): ConteudoPlanoPrescrito {
  return {
    nome: nome.trim(),
    blocos: blocos.map((bloco) => ({
      nome: bloco.nome.trim(),
      objetivo: bloco.objetivo,
      semanas: lerSemanas(bloco.semanas) ?? null,
      regra: bloco.regra,
      dias: DIAS_DA_SEMANA.map((dia) => ({ dia, prescricaoId: bloco.dias[dia] })),
    })),
  };
}

const ehObjeto = (valor: unknown): valor is Record<string, unknown> =>
  typeof valor === 'object' && valor !== null && !Array.isArray(valor);
const textoOpcional = (valor: unknown) => valor === undefined || typeof valor === 'string';

function ehBloco(bloco: unknown): boolean {
  if (!ehObjeto(bloco) || !ehObjeto(bloco.dias)) return false;
  const { dias } = bloco;
  return typeof bloco.chave === 'string' && typeof bloco.nome === 'string' && typeof bloco.semanas === 'string' &&
    Object.keys(OBJETIVOS).includes(bloco.objetivo as string) && Object.keys(REGRAS).includes(bloco.regra as string) &&
    DIAS_DA_SEMANA.every((dia) => dias[dia] === null || typeof dias[dia] === 'string');
}

/** Rascunho guardado em outro formato ou estragado é descartado. */
export function ehRascunhoDoPlano(valor: unknown): valor is RascunhoDoPlano {
  if (!ehObjeto(valor) || typeof valor.nome !== 'string' || !textoOpcional(valor.tentativaId) || !textoOpcional(valor.falha)) return false;
  if (valor.versaoBase !== undefined && !Number.isInteger(valor.versaoBase)) return false;
  const { blocos } = valor;
  return Array.isArray(blocos) && blocos.length > 0 && blocos.every(ehBloco) &&
    new Set(blocos.map((bloco: BlocoEmRascunho) => bloco.chave)).size === blocos.length;
}
