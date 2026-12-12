import type {
  ConsultaCadastroProfissional,
  PedidoCadastroProfissional,
  ReapresentarCadastroProfissional,
  SolicitarCadastroProfissional,
} from '@academia/contracts';

import { type AuthSession, NotAuthenticatedError } from '../../application/auth/AuthSession';

export const LIMITE_CIP_BYTES = 5 * 1024 * 1024;
export const TIPOS_CIP = ['image/jpeg', 'image/png'] as const;
export type TipoCip = typeof TIPOS_CIP[number];
export interface AnexoCip {
  nome: string;
  uri: string;
  tipo: TipoCip;
  file?: File;
}

export class CadastroProfissionalApi {
  constructor(
    private readonly baseUrl: string,
    private readonly session: Pick<AuthSession, 'email' | 'getAccessToken'>,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async consultar(email: string): Promise<PedidoCadastroProfissional | null> {
    const response = await this.request(email, '', { method: 'GET', headers: { 'Content-Type': 'application/json' } });
    const { pedido } = await response.json() as ConsultaCadastroProfissional;
    this.exigirConta(email);
    return pedido;
  }

  async solicitar(email: string, dados: SolicitarCadastroProfissional): Promise<PedidoCadastroProfissional> {
    const response = await this.request(email, '', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dados),
    }, true);
    if (response.status === 409) {
      // Recupera o pedido quando um envio anterior foi gravado, mas a resposta se perdeu.
      const pedido = await this.consultar(email);
      if (pedido) return pedido;
      throw new Error('Pedido de cadastro profissional indisponível');
    }
    return this.lerPedido(email, response);
  }

  async reapresentar(email: string, dados: ReapresentarCadastroProfissional, cip?: AnexoCip): Promise<PedidoCadastroProfissional> {
    const body = new FormData();
    for (const [chave, valor] of Object.entries(dados)) body.append(chave, String(valor));
    if (cip) {
      // React Native envia a URI por FormData. No navegador, o seletor fornece um File.
      const nome = cip.tipo === 'image/png' ? 'cip.png' : 'cip.jpg';
      if (cip.file) body.append('cip', cip.file.slice(0, cip.file.size, cip.tipo), nome);
      else body.append('cip', { uri: cip.uri, name: nome, type: cip.tipo } as unknown as Blob);
    }
    const response = await this.request(email, '/reapresentacao', { method: 'POST', body }, true);
    if (response.status === 409) {
      const pedido = await this.consultar(email);
      if (pedido && (pedido.rodada ?? 1) > dados.rodada) return pedido;
      throw new Error('A situação do pedido mudou. Atualize o cadastro profissional.');
    }
    return this.lerPedido(email, response);
  }

  async abrirCip(email: string, cadastroId: string): Promise<string> {
    const response = await this.request(email, `/${encodeURIComponent(cadastroId)}/cip`, { method: 'GET' });
    const uri = await lerImagem(await response.blob());
    this.exigirConta(email);
    return uri;
  }

  async encerrar(email: string): Promise<PedidoCadastroProfissional> {
    const response = await this.request(email, '', { method: 'DELETE' });
    return this.lerPedido(email, response);
  }

  private async lerPedido(email: string, response: Response): Promise<PedidoCadastroProfissional> {
    const pedido = await response.json() as PedidoCadastroProfissional;
    this.exigirConta(email);
    return pedido;
  }

  private async request(email: string, path: string, options: RequestInit, aceitarConflito = false): Promise<Response> {
    this.exigirConta(email);
    const token = await this.session.getAccessToken();
    this.exigirConta(email);
    const response = await this.fetchFn(`${this.baseUrl}/cadastro-profissional${path}`, {
      ...options,
      headers: { ...options.headers, Authorization: `Bearer ${token}` },
    });
    this.exigirConta(email);
    if (!response.ok && !(aceitarConflito && response.status === 409)) {
      throw new Error(`Cadastro profissional: HTTP ${response.status}`);
    }
    return response;
  }

  private exigirConta(email: string): void {
    if (this.session.email !== email) throw new NotAuthenticatedError();
  }
}

function lerImagem(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onerror = () => reject(leitor.error);
    leitor.onload = () => {
      if (typeof leitor.result === 'string') resolve(leitor.result);
      else reject(new Error('Imagem da CIP indisponível'));
    };
    leitor.readAsDataURL(blob);
  });
}
