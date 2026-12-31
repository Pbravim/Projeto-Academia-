import type { ProblemaDoTreino } from './limitesDoCodigo';

export type MotivoCodigoTreino =
  | 'formato'
  | 'sem_conta'
  | 'sem_internet'
  | 'muitas_tentativas'
  | 'limite'
  | 'nao_encontrado'
  | 'treino_invalido'
  | 'falha';

/** Falha ao gerar, listar, abrir ou cancelar um código. Não carrega o código nem o treino. */
export class CodigoTreinoError extends Error {
  constructor(readonly motivo: MotivoCodigoTreino, readonly problema?: ProblemaDoTreino) {
    super(`codigo_treino.${motivo}`);
  }
}
