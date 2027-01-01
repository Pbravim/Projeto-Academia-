import type { PlanoPrescritoRecebido } from '@academia/contracts';

import { NotAuthenticatedError } from '../auth/AuthSession';

/**
 * `novo`: ainda não usado. `em-uso`: é o plano ativo, na versão vigente. `atualizacao`: é o plano
 * ativo, numa versão anterior. `sem-fichas`: é o plano ativo e os blocos já são os da versão vigente
 * (vieram pela conta, de outro aparelho), mas as fichas de cada dia não estão aqui. `guardado`: já
 * foi usado e está guardado no aparelho.
 */
export type SituacaoDoPlanoPrescrito = 'novo' | 'em-uso' | 'atualizacao' | 'sem-fichas' | 'guardado';
export interface PlanoPrescritoDoAluno extends PlanoPrescritoRecebido {
  situacao: SituacaoDoPlanoPrescrito;
  /** O plano local correspondente, quando `guardado`. */
  planoLocalId?: string;
  /** Na `atualizacao`: onde o aluno passa a estar se aplicar agora, pela escolha do personal. */
  continuaEm?: { bloco: string; semana: number };
}
export interface PlanoGuardadoDoAluno { id: string; nome: string; doPersonal: string | null }
export interface PlanosDoPersonal { planos: PlanoPrescritoDoAluno[]; guardados: PlanoGuardadoDoAluno[] }

interface Api { planosRecebidos(): Promise<PlanoPrescritoRecebido[]> }
interface Locais {
  doPersonal(contaId: string): Promise<{ planoId: string; prescritoId: string; versao: number | null; versaoDosBlocos: number | null; ativo: boolean }[]>;
  completarFichas(contaId: string, plano: PlanoPrescritoRecebido): Promise<boolean>;
  guardados(contaId: string): Promise<PlanoGuardadoDoAluno[]>;
  adotar(contaId: string, plano: PlanoPrescritoRecebido, dataInicio: string, hoje: Date): Promise<void>;
  inicioAoAplicar(contaId: string, plano: PlanoPrescritoRecebido, hoje: Date): Promise<string | null>;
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
    /** Uma versão acabou de ser aplicada: a posição do aluno pode ter mudado. Não espera nem falha a aplicação. */
    private readonly aposUsar: () => void = () => undefined,
  ) {}

  async recebidos(): Promise<PlanosDoPersonal> {
    const contaId = this.conta();
    const [recebidos, locais, guardados] = await Promise.all([
      this.apiDaConta(contaId).planosRecebidos(), this.locais.doPersonal(contaId), this.locais.guardados(contaId),
    ]);
    if (contaId !== this.contaAtual()) throw new NotAuthenticatedError();
    const planos = recebidos.map((plano): PlanoPrescritoDoAluno => {
      const local = locais.find((l) => l.prescritoId === plano.id);
      if (!local) return { ...plano, situacao: 'novo' };
      if (!local.ativo) return { ...plano, situacao: 'guardado', planoLocalId: local.planoId };
      if (local.versao === plano.versao) return { ...plano, situacao: 'em-uso' };
      return { ...plano, situacao: local.versaoDosBlocos === plano.versao ? 'sem-fichas' : 'atualizacao' };
    });
    for (const plano of planos) await this.anunciarPosicao(contaId, plano);
    // O plano guardado que aparece na lista do personal não se repete na dos guardados.
    const naLista = new Set(planos.map((plano) => plano.planoLocalId));
    return { planos, guardados: guardados.filter((plano) => !naLista.has(plano.id)) };
  }

  /** Só anuncia a posição que `adotar` vai de fato aplicar: plano em uso, já começado. */
  private async anunciarPosicao(contaId: string, plano: PlanoPrescritoDoAluno): Promise<void> {
    const posicao = plano.posicaoDoAluno;
    if (plano.situacao !== 'atualizacao' || !posicao) return;
    if (await this.locais.inicioAoAplicar(contaId, plano, this.now())) {
      plano.continuaEm = { bloco: plano.blocos[posicao.bloco].nome, semana: posicao.semana };
    }
  }

  /** Passa a usar o plano (ou aplica a versão nova dele); `dataInicio` só vale quando o plano entra em uso agora. */
  async usar(plano: PlanoPrescritoRecebido, dataInicio: string): Promise<void> {
    const contaId = this.conta();
    await this.locais.adotar(contaId, plano, dataInicio, this.now());
    await this.concluir(contaId);
    try {
      this.aposUsar();
    } catch {
      // A versão já está aplicada; o relatório vai na próxima vez.
    }
  }

  /** Traz para este aparelho as fichas de cada dia de um plano que chegou pela conta, sem trocar a estrutura dele. */
  async carregarFichas(plano: PlanoPrescritoRecebido): Promise<void> {
    const contaId = this.conta();
    if (!await this.locais.completarFichas(contaId, plano)) throw new PlanoGuardadoIndisponivelError();
    await this.concluir(contaId);
  }

  async voltarPara(planoId: string): Promise<void> {
    const contaId = this.conta();
    if (!await this.locais.voltarPara(contaId, planoId)) throw new PlanoGuardadoIndisponivelError();
    await this.concluir(contaId);
  }

  /** A troca já está gravada: carregar o bloco de hoje pode falhar sem desfazê-la (a aba do plano tenta de novo ao abrir). */
  private async concluir(contaId: string) {
    try {
      await this.aplicarBlocoDoDia.execute(this.now());
    } catch {
      // Segue: quem mostra o plano é avisado de qualquer forma e recarrega o bloco do dia.
    } finally {
      this.aoMudar(contaId);
    }
  }

  private conta() {
    const contaId = this.contaAtual();
    if (!contaId) throw new NotAuthenticatedError();
    return contaId;
  }
}
