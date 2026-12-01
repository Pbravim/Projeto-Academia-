import type { DiaDaSemana, DiaPlanoConectado, PropostaPlanoSemanalRecebida } from '@academia/contracts';

import { NotAuthenticatedError } from '../auth/AuthSession';

interface PropostasApi {
  propostasRecebidas(): Promise<PropostaPlanoSemanalRecebida[]>;
  aplicarDiaProposto(id: string, dia: DiaDaSemana): Promise<DiaPlanoConectado>;
}

export class PropostasPlano {
  constructor(
    private readonly contaAtual: () => string | null,
    private readonly apiDaConta: (contaId: string) => PropostasApi,
    private readonly plano: { aplicarDia(contaId: string, dia: DiaPlanoConectado): Promise<void> },
  ) {}

  async recebidas() {
    const contaId = this.conta();
    const propostas = await this.apiDaConta(contaId).propostasRecebidas();
    if (contaId !== this.contaAtual()) throw new NotAuthenticatedError();
    return propostas;
  }

  async aplicar(propostaId: string, dia: DiaDaSemana) {
    const contaId = this.conta();
    const aplicado = await this.apiDaConta(contaId).aplicarDiaProposto(propostaId, dia);
    if (contaId !== this.contaAtual()) throw new NotAuthenticatedError();
    await this.plano.aplicarDia(contaId, aplicado);
  }

  private conta() {
    const id = this.contaAtual();
    if (!id) throw new NotAuthenticatedError();
    return id;
  }
}
