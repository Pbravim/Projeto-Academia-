import type { DiaPlanoConectado } from '@academia/contracts';

import type { DiaSemana } from '../entities/DiaSemana';

export type PlanoSemanal = Record<DiaSemana, string | null>;
export type DiasConectados = Partial<Record<DiaSemana, DiaPlanoConectado>>;

export interface PlanoSemanalRepository {
  getPlano(): Promise<PlanoSemanal>;
  getDiasConectados?(): Promise<DiasConectados>;
  setDia(dia: DiaSemana, treinoId: string | null): Promise<void>;
  clearTreino(treinoId: string): Promise<void>;
}
