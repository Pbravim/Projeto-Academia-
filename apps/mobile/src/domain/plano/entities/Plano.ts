import type { TrechoDoHistorico } from '@academia/contracts';

export type ObjetivoBloco = 'hipertrofia' | 'forca' | 'resistencia' | 'deload' | 'livre';
export type RegraProgressao = 'dupla' | 'linear' | 'deload' | 'livre';

export const OBJETIVOS_BLOCO: readonly ObjetivoBloco[] = ['hipertrofia', 'forca', 'resistencia', 'deload', 'livre'];
export const REGRAS_PROGRESSAO: readonly RegraProgressao[] = ['dupla', 'linear', 'deload', 'livre'];

/** Um trecho do ciclo com objetivo, duração e a sua semana modelo. */
export interface BlocoPlano {
  id: string;
  nome: string;
  ordem: number;
  objetivo: ObjetivoBloco;
  /** `null` = sem fim (quem não periodiza tem um bloco só, assim). */
  semanas: number | null;
  regra: RegraProgressao;
}

export interface Plano {
  id: string;
  nome: string;
  /** Primeiro dia da semana 1, como `AAAA-MM-DD`; `null` = plano sem calendário. */
  dataInicio: string | null;
  /** Bloco cuja semana modelo está em uso no Plano da Semana. */
  blocoAplicadoId: string | null;
  blocos: BlocoPlano[];
  /**
   * Trechos já vividos antes de o personal mudar a posição do aluno (#254). Só o relatório os usa:
   * `dataInicio` é a data que conta as semanas, e não necessariamente o dia em que o aluno começou.
   */
  trechosAnteriores?: TrechoDoHistorico[];
}

export interface PosicaoNoPlano {
  bloco: BlocoPlano;
  indiceBloco: number;
  /** 1 = primeira semana do bloco. */
  semanaNoBloco: number;
  /** 1 = primeira semana do plano. */
  semanaNoPlano: number;
  /** Soma das durações; `null` quando algum bloco não tem fim. */
  totalSemanas: number | null;
  /** A data de início ainda não chegou. */
  naoIniciado: boolean;
  /** Passou da última semana do último bloco. */
  encerrado: boolean;
}

const DIA_MS = 86_400_000;

function diaUtc(ano: number, mes: number, dia: number): number {
  return Date.UTC(ano, mes, dia) / DIA_MS;
}

/** Dias inteiros entre a data de início e hoje, pelo calendário local (sem tropeçar em horário de verão). */
function diasDesde(dataInicio: string, hoje: Date): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dataInicio);
  if (!m) return null;
  const inicio = diaUtc(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return diaUtc(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()) - inicio;
}

export function totalSemanasDoPlano(blocos: readonly BlocoPlano[]): number | null {
  let total = 0;
  for (const bloco of blocos) {
    if (bloco.semanas == null) return null;
    total += bloco.semanas;
  }
  return total;
}

/**
 * Em que bloco e em que semana o aluno está hoje. A semana do plano conta de
 * sete em sete dias a partir da data de início. Antes do início vale a primeira
 * semana do primeiro bloco; depois do fim, a última semana do último bloco.
 */
export function posicaoNoPlano(plano: Plano, hoje: Date): PosicaoNoPlano | null {
  const blocos = [...plano.blocos].sort((a, b) => a.ordem - b.ordem);
  if (blocos.length === 0) return null;
  const totalSemanas = totalSemanasDoPlano(blocos);

  const dias = plano.dataInicio ? diasDesde(plano.dataInicio, hoje) : null;
  const naoIniciado = dias != null && dias < 0;
  const semanaNoPlano = dias == null || naoIniciado ? 1 : Math.floor(dias / 7) + 1;

  let primeiraSemanaDoBloco = 1;
  for (let i = 0; i < blocos.length; i++) {
    const bloco = blocos[i];
    const ultimaSemanaDoBloco = bloco.semanas == null ? Infinity : primeiraSemanaDoBloco + bloco.semanas - 1;
    if (semanaNoPlano <= ultimaSemanaDoBloco) {
      return {
        bloco, indiceBloco: i, semanaNoBloco: semanaNoPlano - primeiraSemanaDoBloco + 1,
        semanaNoPlano, totalSemanas, naoIniciado, encerrado: false,
      };
    }
    primeiraSemanaDoBloco = ultimaSemanaDoBloco + 1;
  }

  const ultimo = blocos[blocos.length - 1];
  return {
    bloco: ultimo, indiceBloco: blocos.length - 1, semanaNoBloco: ultimo.semanas ?? 1,
    semanaNoPlano, totalSemanas, naoIniciado: false, encerrado: true,
  };
}
