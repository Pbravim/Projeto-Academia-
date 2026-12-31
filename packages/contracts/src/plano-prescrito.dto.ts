import type { DiaPlanoConectado, DiaProposto } from './proposta-plano-semanal.dto';

export type ObjetivoBlocoPrescrito = 'hipertrofia' | 'forca' | 'resistencia' | 'deload' | 'livre';
export type RegraBlocoPrescrito = 'dupla' | 'linear' | 'deload' | 'livre';

/** Um trecho do plano do personal: objetivo, duração, regra de progressão e a ficha de cada dia da semana. */
export interface BlocoPrescrito {
  nome: string;
  objetivo: ObjetivoBlocoPrescrito;
  /** `null` = sem fim; só o último bloco pode ser assim. */
  semanas: number | null;
  regra: RegraBlocoPrescrito;
  /** Os sete dias da semana modelo; `prescricaoId` nulo é dia livre. */
  dias: DiaProposto[];
}

export interface ConteudoPlanoPrescrito {
  nome: string;
  blocos: BlocoPrescrito[];
}

export interface PublicarPlanoPrescrito extends ConteudoPlanoPrescrito {
  id: string;
  vinculoId: string;
}

export interface AtualizarPlanoPrescrito extends ConteudoPlanoPrescrito {
  /** Versão que o personal tinha aberta: outra versão publicada no meio do caminho recusa a atualização. */
  versaoBase: number;
}

export interface DiaDoPlanoPrescrito extends DiaPlanoConectado {
  /** Revisão da ficha no momento da leitura; o app a usa para ligar o dia à ficha. */
  estadoRev?: number;
  /** A ficha do dia foi arquivada ou retirada depois da publicação do plano. */
  indisponivel?: true;
}

export interface BlocoPrescritoRecebido extends Omit<BlocoPrescrito, 'dias'> {
  dias: DiaDoPlanoPrescrito[];
}

/** A versão vigente de um plano publicado pelo personal para o aluno do vínculo. */
export interface PlanoPrescritoRecebido {
  id: string;
  vinculoId: string;
  nomePersonal: string;
  versao: number;
  publicadoEm: string;
  nome: string;
  blocos: BlocoPrescritoRecebido[];
}
