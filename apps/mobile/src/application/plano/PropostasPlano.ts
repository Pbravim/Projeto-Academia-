import type { DiaDaSemana, DiaPlanoAplicado, PrescricaoRecebida, PropostaPlanoSemanalRecebida } from '@academia/contracts';

import { NotAuthenticatedError } from '../auth/AuthSession';

interface PropostasApi {
  propostasRecebidas(substituicoes?: boolean): Promise<PropostaPlanoSemanalRecebida[]>;
  aplicarDiaProposto(id: string, dia: DiaDaSemana): Promise<DiaPlanoAplicado>;
}

type FichaSubstituta = Pick<PrescricaoRecebida, 'id' | 'nome' | 'estadoRev'>;

export class PropostasPlano {
  constructor(
    private readonly contaAtual: () => string | null,
    private readonly apiDaConta: (contaId: string) => PropostasApi,
    private readonly plano: { aplicarDia(contaId: string, dia: DiaPlanoAplicado, exigirFichaLocal?: boolean): Promise<void> },
  ) {}

  async recebidas(substituicoes = false) {
    const contaId = this.conta();
    const propostas = await this.apiDaConta(contaId).propostasRecebidas(substituicoes);
    if (contaId !== this.contaAtual()) throw new NotAuthenticatedError();
    return propostas;
  }

  async aplicar(propostaId: string, dia: DiaDaSemana) {
    const contaId = this.conta();
    const aplicado = await this.apiDaConta(contaId).aplicarDiaProposto(propostaId, dia);
    if (contaId !== this.contaAtual()) throw new NotAuthenticatedError();
    await this.plano.aplicarDia(contaId, aplicado);
  }

  escolherSubstituta(dia: DiaDaSemana, substituiPrescricaoId: string, ficha: FichaSubstituta | null) {
    return this.plano.aplicarDia(this.conta(), {
      dia, substituiPrescricaoId, prescricaoId: ficha?.id ?? null, nome: ficha?.nome ?? null, estadoRev: ficha?.estadoRev,
    }, true);
  }

  private conta() {
    const id = this.contaAtual();
    if (!id) throw new NotAuthenticatedError();
    return id;
  }
}
