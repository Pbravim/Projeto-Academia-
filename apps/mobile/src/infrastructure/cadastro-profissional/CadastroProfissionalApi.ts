import type {
  ConsultaCadastroProfissional,
  PedidoCadastroProfissional,
  SolicitarCadastroProfissional,
} from '@academia/contracts';

import { type AuthSession, NotAuthenticatedError } from '../../application/auth/AuthSession';

export class CadastroProfissionalApi {
  constructor(
    private readonly baseUrl: string,
    private readonly session: Pick<AuthSession, 'email' | 'getAccessToken'>,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async consultar(email: string): Promise<PedidoCadastroProfissional | null> {
    const response = await this.request(email);
    const { pedido } = await response.json() as ConsultaCadastroProfissional;
    this.exigirConta(email);
    return pedido;
  }

  async solicitar(email: string, dados: SolicitarCadastroProfissional): Promise<PedidoCadastroProfissional> {
    const response = await this.request(email, dados);
    if (response.status === 409) {
      // Recupera o pedido quando um envio anterior foi gravado, mas a resposta se perdeu.
      const pedido = await this.consultar(email);
      if (pedido) return pedido;
      throw new Error('Pedido de cadastro profissional indisponível');
    }
    const pedido = await response.json() as PedidoCadastroProfissional;
    this.exigirConta(email);
    return pedido;
  }

  private async request(email: string, dados?: SolicitarCadastroProfissional): Promise<Response> {
    this.exigirConta(email);
    const token = await this.session.getAccessToken();
    this.exigirConta(email);
    const response = await this.fetchFn(`${this.baseUrl}/cadastro-profissional`, {
      method: dados ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: dados && JSON.stringify(dados),
    });
    this.exigirConta(email);
    if (!response.ok && !(dados && response.status === 409)) {
      throw new Error(`Cadastro profissional: HTTP ${response.status}`);
    }
    return response;
  }

  private exigirConta(email: string): void {
    if (this.session.email !== email) throw new NotAuthenticatedError();
  }
}
