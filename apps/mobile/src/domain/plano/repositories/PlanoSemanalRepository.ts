import type { DiaPlanoConectado } from '@academia/contracts';

import type { DiaSemana } from '../entities/DiaSemana';

export type PlanoSemanal = Record<DiaSemana, string | null>;
export type DiaPlanejadoConectado = DiaPlanoConectado & { aguardandoSubstituicao?: 'arquivada' | 'retirada' };
export type DiasConectados = Partial<Record<DiaSemana, DiaPlanejadoConectado>>;

export class DiaPlanejadoIndisponivelError extends Error {
  constructor() { super('O dia ou a ficha já mudou.'); }
}

export interface PlanoSemanalRepository {
  getPlano(): Promise<PlanoSemanal>;
  getDiasConectados?(): Promise<DiasConectados>;
  setDia(dia: DiaSemana, treinoId: string | null): Promise<void>;
  clearTreino(treinoId: string): Promise<void>;
}
