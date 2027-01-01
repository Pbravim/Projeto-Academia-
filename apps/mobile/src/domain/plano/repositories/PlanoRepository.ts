import type { DiaSemana } from '../entities/DiaSemana';
import type { EstruturaPlano } from '../entities/EstruturaPlano';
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
  /**
   * Grava nome, data de início e a lista de blocos do plano ativo, na ordem
   * recebida: cria os novos, atualiza os existentes e apaga os que saíram. Se o
   * bloco em uso saiu, o plano fica sem bloco aplicado até o próximo
   * `aplicarBloco`. Lança `EstruturaPlanoInvalidaError` se a estrutura não vale.
   */
  salvarEstrutura(estrutura: EstruturaPlano): Promise<Plano>;
  /**
   * Muda um dia da semana modelo de um bloco que NÃO está em uso. Devolve
   * `false` se o bloco é o aplicado (aí quem manda é o Plano da Semana) ou não existe.
   */
  setDiaDoBloco(blocoId: string, dia: DiaSemana, treinoId: string | null): Promise<boolean>;
}
