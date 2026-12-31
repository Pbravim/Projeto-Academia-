import type { PlanoPrescritoRecebido } from '@academia/contracts';

import { NotAuthenticatedError } from '../auth/AuthSession';

/** `novo`: ainda não usado. `em-uso`: é o plano ativo, na versão vigente. `atualizacao`: é o plano ativo, numa versão anterior. */
export type SituacaoDoPlanoPrescrito = 'novo' | 'em-uso' | 'atualizacao';
export interface PlanoPrescritoDoAluno extends PlanoPrescritoRecebido { situacao: SituacaoDoPlanoPrescrito }
export interface PlanoGuardadoDoAluno { id: string; nome: string; doPersonal: string | null }
export interface PlanosDoPersonal { planos: PlanoPrescritoDoAluno[]; guardados: PlanoGuardadoDoAluno[] }

interface Api { planosRecebidos(): Promise<PlanoPrescritoRecebido[]> }
interface Locais {
  emUso(contaId: string): Promise<{ prescritoId: string; versao: number } | null>;
  guardados(): Promise<PlanoGuardadoDoAluno[]>;
  adotar(contaId: string, plano: PlanoPrescritoRecebido, dataInicio: string): Promise<void>;
  voltarPara(contaId: string, planoId: string): Promise<boolean>;
}

export class PlanoGuardadoIndisponivelError extends Error {}

/**
 * Planos em blocos que o personal publicou para o aluno (P3). Nada troca sozinho: o plano só
 * vira o "Meu plano" quando o aluno pede, e o plano que estava em uso fica guardado.
 */
export class PlanosPrescritos {
  constructor(
    private readonly contaAtual: () => string | null,
    private readonly apiDaConta: (contaId: string) => Api,
    private readonly locais: Locais,
    /** Escolhe o bloco de hoje do plano ativo e carrega a semana dele. */
    private readonly aplicarBlocoDoDia: { execute(hoje?: Date): Promise<unknown> },
    /** A semana em uso mudou: quem mostra o plano precisa ler de novo. */
    private readonly aoMudar: (contaId: string) => void = () => undefined,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async recebidos(): Promise<PlanosDoPersonal> {
    const contaId = this.conta();
    const [recebidos, emUso, guardados] = await Promise.all([
      this.apiDaConta(contaId).planosRecebidos(), this.locais.emUso(contaId), this.locais.guardados(),
    ]);
    if (contaId !== this.contaAtual()) throw new NotAuthenticatedError();
    const situacao = (plano: PlanoPrescritoRecebido): SituacaoDoPlanoPrescrito =>
      emUso?.prescritoId !== plano.id ? 'novo' : emUso.versao < plano.versao ? 'atualizacao' : 'em-uso';
    return { planos: recebidos.map((plano) => ({ ...plano, situacao: situacao(plano) })), guardados };
  }

  /** Passa a usar o plano (ou aplica a versão nova dele); `dataInicio` só vale quando o plano entra em uso agora. */
  async usar(plano: PlanoPrescritoRecebido, dataInicio: string): Promise<void> {
    const contaId = this.conta();
    await this.locais.adotar(contaId, plano, dataInicio);
    await this.concluir(contaId);
  }

  async voltarPara(planoId: string): Promise<void> {
    const contaId = this.conta();
    if (!await this.locais.voltarPara(contaId, planoId)) throw new PlanoGuardadoIndisponivelError();
    await this.concluir(contaId);
  }

  private async concluir(contaId: string) {
    await this.aplicarBlocoDoDia.execute(this.now());
    this.aoMudar(contaId);
  }

  private conta() {
    const contaId = this.contaAtual();
    if (!contaId) throw new NotAuthenticatedError();
    return contaId;
  }
}
