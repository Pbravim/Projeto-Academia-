import type {
  BlocoPrescrito, ConteudoPlanoPrescrito, DiaDaSemana, ObjetivoBlocoPrescrito, PlanoPrescritoRecebido, RegraBlocoPrescrito,
} from '@academia/contracts';

import { DIAS_SEMANA } from '../../domain/plano/entities/DiaSemana';
import { OBJETIVOS_BLOCO, REGRAS_PROGRESSAO } from '../../domain/plano/entities/Plano';

export const MAXIMO_BLOCOS = 20;
export const MAXIMO_SEMANAS = 52;

/** Um bloco como o personal o edita: a duração é texto (vazio = sem fim) e cada dia aponta para uma ficha ou fica livre. */
export interface BlocoEmRascunho {
  /** Só para a tela (chave de lista); não vai para o servidor. */
  chave: string;
  /** Posição na versão publicada; ausente em bloco novo. */
  origem?: number;
  nome: string;
  objetivo: ObjetivoBlocoPrescrito;
  semanas: string;
  regra: RegraBlocoPrescrito;
  dias: Partial<Record<DiaDaSemana, string | null>>;
}
export interface PlanoEmRascunho { nome: string; blocos: BlocoEmRascunho[] }

export type ErroDoPlano = 'nome-do-plano' | 'sem-blocos' | 'nome-do-bloco' | 'duracao' | 'bloco-sem-fim-no-meio' | 'ficha-indisponivel';

let proximaChave = 0;
export function blocoNovo(ordem: number, nome: string): BlocoEmRascunho {
  return { chave: `bloco-${++proximaChave}`, nome: `${nome} ${ordem}`.trim(), objetivo: 'livre', semanas: '4', regra: 'livre', dias: {} };
}

/** O plano publicado de volta ao editor. Ficha que saiu do ar some do dia: o personal escolhe outra antes de publicar. */
export function rascunhoDoPlano(plano: PlanoPrescritoRecebido): PlanoEmRascunho {
  return {
    nome: plano.nome,
    blocos: plano.blocos.map((bloco, indice) => ({
      chave: `bloco-${++proximaChave}`,
      origem: indice,
      nome: bloco.nome,
      objetivo: OBJETIVOS_BLOCO.includes(bloco.objetivo) ? bloco.objetivo : 'livre',
      semanas: bloco.semanas == null ? '' : String(bloco.semanas),
      regra: REGRAS_PROGRESSAO.includes(bloco.regra) ? bloco.regra : 'livre',
      dias: Object.fromEntries(bloco.dias.map(({ dia, prescricaoId, indisponivel }) => [dia, indisponivel ? null : prescricaoId])),
    })),
  };
}

/**
 * O que será publicado, ou o primeiro problema do rascunho. `fichasDisponiveis` são as fichas do
 * vínculo que o aluno pode executar hoje: dia que aponta para outra não é publicado.
 */
export function lerPlano(rascunho: PlanoEmRascunho, fichasDisponiveis: readonly string[]): ConteudoPlanoPrescrito | ErroDoPlano {
  const nome = rascunho.nome.trim();
  if (!nome || nome.length > 120) return 'nome-do-plano';
  if (!rascunho.blocos.length || rascunho.blocos.length > MAXIMO_BLOCOS) return 'sem-blocos';
  const blocos: BlocoPrescrito[] = [];
  for (const [indice, bloco] of rascunho.blocos.entries()) {
    const nomeDoBloco = bloco.nome.trim();
    if (!nomeDoBloco || nomeDoBloco.length > 120) return 'nome-do-bloco';
    const texto = bloco.semanas.trim();
    const semanas = texto ? Number(texto) : null;
    if (semanas !== null && (!/^\d+$/.test(texto) || semanas < 1 || semanas > MAXIMO_SEMANAS)) return 'duracao';
    if (semanas === null && indice < rascunho.blocos.length - 1) return 'bloco-sem-fim-no-meio';
    const dias = DIAS_SEMANA.map((dia) => ({ dia, prescricaoId: bloco.dias[dia] ?? null }));
    if (dias.some(({ prescricaoId }) => prescricaoId && !fichasDisponiveis.includes(prescricaoId))) return 'ficha-indisponivel';
    blocos.push({ nome: nomeDoBloco, objetivo: bloco.objetivo, semanas, regra: bloco.regra, dias });
  }
  return { nome, blocos };
}

/** Semanas do plano inteiro; `null` quando o último bloco não tem fim ou alguma duração não vale. */
export function totalDeSemanas(blocos: readonly Pick<BlocoPrescrito, 'semanas'>[]): number | null {
  let total = 0;
  for (const { semanas } of blocos) {
    if (semanas == null) return null;
    total += semanas;
  }
  return total;
}
