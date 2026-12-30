import type { Plano } from '../entities/Plano';

import type { PlanoSemanal } from './PlanoSemanalRepository';

export interface PlanoRepository {
  /** O plano em uso, com os blocos em ordem; `null` se não houver. */
  getAtivo(): Promise<Plano | null>;
  /** A semana modelo de um bloco (a do bloco aplicado é o próprio Plano da Semana). */
  getSemanaDoBloco(blocoId: string): Promise<PlanoSemanal>;
  /**
   * Passa a usar a semana modelo deste bloco: guarda a semana em uso no bloco
   * que sai e carrega a do bloco que entra. Devolve `false` se ele já era o
   * bloco aplicado ou não pertence ao plano ativo.
   */
  aplicarBloco(blocoId: string): Promise<boolean>;
}
