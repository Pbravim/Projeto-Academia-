import type { ObjetivoBloco, RegraProgressao } from './Plano';
import { OBJETIVOS_BLOCO, REGRAS_PROGRESSAO } from './Plano';

/** Um bloco como o editor o envia: `id` nulo é bloco novo. */
export interface BlocoEditado {
  id: string | null;
  nome: string;
  objetivo: ObjetivoBloco;
  semanas: number | null;
  regra: RegraProgressao;
}

export interface EstruturaPlano {
  nome: string;
  dataInicio: string | null;
  blocos: BlocoEditado[];
}

export type ErroEstrutura =
  | 'sem-blocos'
  | 'nome-do-plano'
  | 'nome-do-bloco'
  | 'duracao'
  | 'bloco-sem-fim-no-meio'
  | 'data-inicio'
  | 'objetivo'
  | 'regra';

export class EstruturaPlanoInvalidaError extends Error {
  constructor(readonly motivo: ErroEstrutura) { super(`Plano inválido: ${motivo}`); }
}

export const SEMANAS_MAX_BLOCO = 52;

function dataValida(data: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

/** O primeiro problema da estrutura, ou `null` se ela pode ser gravada. */
export function erroDaEstrutura(estrutura: EstruturaPlano): ErroEstrutura | null {
  if (estrutura.blocos.length === 0) return 'sem-blocos';
  if (!estrutura.nome.trim()) return 'nome-do-plano';
  if (estrutura.dataInicio != null && !dataValida(estrutura.dataInicio)) return 'data-inicio';
  for (let i = 0; i < estrutura.blocos.length; i++) {
    const bloco = estrutura.blocos[i];
    if (!bloco.nome.trim()) return 'nome-do-bloco';
    if (!OBJETIVOS_BLOCO.includes(bloco.objetivo)) return 'objetivo';
    if (!REGRAS_PROGRESSAO.includes(bloco.regra)) return 'regra';
    if (bloco.semanas == null) {
      // Bloco sem fim no meio deixaria os seguintes inalcançáveis.
      if (i < estrutura.blocos.length - 1) return 'bloco-sem-fim-no-meio';
    } else if (!Number.isInteger(bloco.semanas) || bloco.semanas < 1 || bloco.semanas > SEMANAS_MAX_BLOCO) {
      return 'duracao';
    }
  }
  return null;
}

/** Plano que anda no calendário (mais de um bloco, ou bloco com duração) precisa de data de início. */
export function precisaDeDataInicio(blocos: readonly Pick<BlocoEditado, 'semanas'>[]): boolean {
  return blocos.length > 1 || blocos.some((b) => b.semanas != null);
}

export function dataLocalIso(data: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${data.getFullYear()}-${p(data.getMonth() + 1)}-${p(data.getDate())}`;
}

export type ModeloDePlanoId = '4+1' | '3+1' | 'linear8';

interface BlocoModelo { nomeChave: 'acumulacao' | 'deload' | 'forca'; objetivo: ObjetivoBloco; semanas: number; regra: RegraProgressao }

/** Pontos de partida prontos; o nome de cada bloco é traduzido por quem mostra. */
export const MODELOS_DE_PLANO: Record<ModeloDePlanoId, readonly BlocoModelo[]> = {
  '4+1': [
    { nomeChave: 'acumulacao', objetivo: 'hipertrofia', semanas: 4, regra: 'dupla' },
    { nomeChave: 'deload', objetivo: 'deload', semanas: 1, regra: 'deload' },
  ],
  '3+1': [
    { nomeChave: 'acumulacao', objetivo: 'hipertrofia', semanas: 3, regra: 'dupla' },
    { nomeChave: 'deload', objetivo: 'deload', semanas: 1, regra: 'deload' },
  ],
  linear8: [
    { nomeChave: 'forca', objetivo: 'forca', semanas: 8, regra: 'linear' },
  ],
};
