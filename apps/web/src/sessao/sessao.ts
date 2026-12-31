import { type ClienteDaApi, type ContaAtual, ErroDaApi } from '../api/cliente';

/** Onde o token de renovação fica entre recarregamentos da aba (sessionStorage no navegador). */
export interface Guarda {
  getItem(chave: string): string | null;
  setItem(chave: string, valor: string): void;
  removeItem(chave: string): void;
}

export const CHAVE_RENOVACAO = 'academia.painel.renovacao';

export type EstadoDaSessao =
  | { tipo: 'carregando' }
  | { tipo: 'fora'; erro: ErroDeEntrada | null }
  | { tipo: 'dentro'; conta: ContaAtual };

export type ErroDeEntrada = 'credenciais' | 'sem-acesso' | 'rede' | 'servidor';

export function temAcessoAoPainel(conta: ContaAtual): boolean {
  const { revisarCadastros, administrarPiloto, acompanharAlunos } = conta.permissoes;
  return conta.papel === 'administrador' || revisarCadastros || administrarPiloto || Boolean(acompanharAlunos);
}

export function erroDeEntrada(erro: unknown): ErroDeEntrada {
  if (!(erro instanceof ErroDaApi)) return 'servidor';
  if (erro.status === 0) return 'rede';
  if (erro.status === 401 || erro.status === 400) return 'credenciais';
  return 'servidor';
}

/**
 * Sessão do painel. O token de acesso fica só na memória; o de renovação fica
 * na guarda da aba, para sobreviver a um recarregamento e sumir ao fechá-la.
 * Conta sem permissão no painel não entra: os tokens dela são descartados.
 */
export class Sessao {
  private accessToken: string | null = null;
  private estadoAtual: EstadoDaSessao = { tipo: 'carregando' };
  private readonly ouvintes = new Set<() => void>();

  constructor(private readonly api: ClienteDaApi, private readonly guarda: Guarda) {}

  get estado(): EstadoDaSessao { return this.estadoAtual; }

  acompanhar = (ouvinte: () => void): (() => void) => {
    this.ouvintes.add(ouvinte);
    return () => { this.ouvintes.delete(ouvinte); };
  };

  /** Ao abrir a página: tenta retomar a sessão guardada na aba. */
  async retomar(): Promise<void> {
    const renovacao = this.guarda.getItem(CHAVE_RENOVACAO);
    if (!renovacao) return this.mudar({ tipo: 'fora', erro: null });
    try {
      const tokens = await this.api.renovar(renovacao);
      await this.entrarCom(tokens.accessToken, tokens.refreshToken);
    } catch (erro) {
      // Sem rede, a sessão guardada continua valendo para a próxima tentativa.
      if (!(erro instanceof ErroDaApi && erro.status === 0)) this.guarda.removeItem(CHAVE_RENOVACAO);
      this.accessToken = null;
      this.mudar({ tipo: 'fora', erro: erro instanceof ErroDaApi && erro.status === 0 ? 'rede' : null });
    }
  }

  async entrar(email: string, senha: string): Promise<void> {
    try {
      const tokens = await this.api.login(email, senha);
      await this.entrarCom(tokens.accessToken, tokens.refreshToken);
    } catch (erro) {
      this.sairLocalmente(erroDeEntrada(erro));
    }
  }

  sair(): void { this.sairLocalmente(null); }

  private async entrarCom(accessToken: string, refreshToken: string): Promise<void> {
    const conta = await this.api.contaAtual(accessToken);
    if (!temAcessoAoPainel(conta)) return this.sairLocalmente('sem-acesso');
    this.accessToken = accessToken;
    this.guarda.setItem(CHAVE_RENOVACAO, refreshToken);
    this.mudar({ tipo: 'dentro', conta });
  }

  private sairLocalmente(erro: ErroDeEntrada | null): void {
    this.accessToken = null;
    this.guarda.removeItem(CHAVE_RENOVACAO);
    this.mudar({ tipo: 'fora', erro });
  }

  private mudar(estado: EstadoDaSessao): void {
    this.estadoAtual = estado;
    for (const ouvinte of this.ouvintes) ouvinte();
  }

  /** Para as telas que chamam a API em nome da conta. */
  tokenDeAcesso(): string | null { return this.accessToken; }

  private renovacaoEmCurso: Promise<string | null> | null = null;

  /**
   * Troca o token de acesso vencido por um novo. Devolve `null` quando a sessão
   * acabou (e leva a pessoa de volta à entrada). Chamadas simultâneas dividem
   * a mesma renovação, porque o token de renovação só vale uma vez.
   */
  renovarAcesso(): Promise<string | null> {
    this.renovacaoEmCurso ??= this.renovarAgora().finally(() => { this.renovacaoEmCurso = null; });
    return this.renovacaoEmCurso;
  }

  private async renovarAgora(): Promise<string | null> {
    const renovacao = this.guarda.getItem(CHAVE_RENOVACAO);
    if (!renovacao) { this.sairLocalmente(null); return null; }
    try {
      const tokens = await this.api.renovar(renovacao);
      this.accessToken = tokens.accessToken;
      this.guarda.setItem(CHAVE_RENOVACAO, tokens.refreshToken);
      return tokens.accessToken;
    } catch (erro) {
      // Sem rede a sessão continua: quem chamou mostra a falha e pode tentar de novo.
      if (erro instanceof ErroDaApi && erro.status === 0) throw erro;
      this.sairLocalmente(null);
      return null;
    }
  }
}
