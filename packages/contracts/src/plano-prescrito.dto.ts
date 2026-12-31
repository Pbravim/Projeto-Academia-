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

/** Onde o aluno continua ao aplicar uma versão nova: a escolha do personal ao publicá-la. */
export interface PosicaoDoAlunoNoPlano {
  /** Índice do bloco na versão nova, a partir de 0. */
  bloco: number;
  /** 1 = primeira semana do bloco. */
  semana: number;
}

export interface PosicaoDoAlunoRecebida extends PosicaoDoAlunoNoPlano {
  /**
   * Versão em que o personal fez a escolha; as seguintes a herdam. O app só a aplica quando a versão
   * que tem é menor que esta. Ausente vale como a própria versão recebida.
   */
  desdeVersao?: number;
}

export interface PublicarPlanoPrescrito extends ConteudoPlanoPrescrito {
  id: string;
  vinculoId: string;
}

export interface AtualizarPlanoPrescrito extends ConteudoPlanoPrescrito {
  /** Versão que o personal tinha aberta: outra versão publicada no meio do caminho recusa a atualização. */
  versaoBase: number;
  /**
   * Só quando a versão nova remove, encurta, alonga ou reordena blocos. Vale no dia em que o aluno a
   * aplica; quem ainda não começou o plano a ignora. Ausente quando não há o que dizer.
   */
  posicaoDoAluno?: PosicaoDoAlunoNoPlano;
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
  /** A escolha desta versão ou a herdada de uma anterior. */
  posicaoDoAluno?: PosicaoDoAlunoRecebida;
}
