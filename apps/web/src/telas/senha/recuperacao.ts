import { ErroDaApi } from '../../api/cliente';
import type { ApiDeSenha } from '../../api/senha';

export interface EstadoDaRecuperacao {
  passo: 'email' | 'codigo';
  /** Para onde o código foi pedido. */
  email: string;
  enviando: boolean;
  falha: string | null;
  /** Um novo pedido antes de um minuto seria ignorado pela API, sem aviso. */
  esperando: boolean;
}

export const SENHA_MINIMA = 8;
/** Em bytes UTF-8, não em caracteres: é o que o hash da API considera. */
export const SENHA_MAXIMA = 72;
const ESPERA_REENVIO_MS = 60_000;

export function mensagemDaFalha(erro: unknown): string {
  const { status, code } = erro instanceof ErroDaApi ? erro : { status: 500, code: undefined };
  if (code === 'CODIGO_SENHA_INVALIDO') return 'Código inválido ou expirado. Confira o mais recente ou peça outro.';
  if (status === 0) return 'Sem resposta do servidor. Confira a conexão e tente de novo.';
  if (status === 400) return 'Confira os dados informados e tente de novo.';
  if (status === 429) return 'Muitas tentativas em pouco tempo. Aguarde um minuto e tente de novo.';
  return 'Não foi possível concluir agora. Tente de novo em instantes.';
}

function erroDosDados(codigo: string, novaSenha: string): string | null {
  if (!/^[a-f0-9]{24}$/i.test(codigo)) return 'O código tem 24 letras e números. Copie-o inteiro do e-mail.';
  if (novaSenha.length < SENHA_MINIMA || new TextEncoder().encode(novaSenha).length > SENHA_MAXIMA) {
    return `A senha nova precisa ter de ${SENHA_MINIMA} a ${SENHA_MAXIMA} caracteres; acentos e emojis contam mais de um.`;
  }
  return null;
}

/** Esqueci minha senha, do pedido do código à senha nova. Um envio por vez. */
export class RecuperacaoDeSenha {
  private estadoAtual: EstadoDaRecuperacao = { passo: 'email', email: '', enviando: false, falha: null, esperando: false };
  private readonly ouvintes = new Set<() => void>();
  private espera: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly api: ApiDeSenha) {}

  get estado(): EstadoDaRecuperacao { return this.estadoAtual; }

  acompanhar = (ouvinte: () => void): (() => void) => {
    this.ouvintes.add(ouvinte);
    return () => { this.ouvintes.delete(ouvinte); };
  };

  async pedir(digitado: string): Promise<void> {
    if (this.estadoAtual.esperando) return;
    const email = digitado.trim();
    if (!(await this.enviar(() => this.api.pedirCodigo(email)))) return;
    this.mudar({ passo: 'codigo', email, esperando: true });
    this.espera = setTimeout(() => this.mudar({ esperando: false }), ESPERA_REENVIO_MS);
  }

  /** Devolve se a senha foi trocada. */
  async redefinir(digitado: string, novaSenha: string): Promise<boolean> {
    const codigo = digitado.trim();
    const falha = erroDosDados(codigo, novaSenha);
    if (falha) {
      this.mudar({ falha });
      return false;
    }
    return this.enviar(() => this.api.redefinir(this.estadoAtual.email, codigo, novaSenha));
  }

  encerrar(): void { clearTimeout(this.espera); }

  private async enviar(acao: () => Promise<void>): Promise<boolean> {
    if (this.estadoAtual.enviando) return false;
    this.mudar({ enviando: true, falha: null });
    try {
      await acao();
      this.mudar({ enviando: false });
      return true;
    } catch (erro) {
      this.mudar({ enviando: false, falha: mensagemDaFalha(erro) });
      return false;
    }
  }

  private mudar(mudanca: Partial<EstadoDaRecuperacao>): void {
    this.estadoAtual = { ...this.estadoAtual, ...mudanca };
    for (const ouvinte of this.ouvintes) ouvinte();
  }
}
