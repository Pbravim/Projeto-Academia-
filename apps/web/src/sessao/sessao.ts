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

/** Só a API recusando o token encerra a sessão: rede, limite de pedidos ou erro do servidor passam. */
const recusouOToken = (erro: unknown) => erro instanceof ErroDaApi && [400, 401, 403].includes(erro.status);

/** A API não chegou a dizer nada sobre o que foi enviado. */
const semVeredito = (erro: unknown) => erro instanceof ErroDaApi && (erro.status === 0 || erro.status === 408 || erro.status === 429 || erro.status >= 500);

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

  /** Fora do painel, mas com a sessão da aba ainda guardada: `retomar` pode trazê-la de volta. */
  get podeRetomar(): boolean {
    return this.estadoAtual.tipo === 'fora' && this.guarda.getItem(CHAVE_RENOVACAO) !== null;
  }

  acompanhar = (ouvinte: () => void): (() => void) => {
    this.ouvintes.add(ouvinte);
    return () => { this.ouvintes.delete(ouvinte); };
  };

  private retomadaEmCurso: Promise<void> | null = null;

  /**
   * Sobe a cada entrada e a cada saída. Toda operação guarda o valor de quando começou e, depois de
   * cada espera, desiste se ele mudou: a resposta atrasada de uma sessão que já acabou não pode
   * reabri-la nem trocar os tokens de quem entrou depois.
   */
  private geracao = 0;

  /**
   * Ao abrir a página: tenta retomar a sessão guardada na aba. Chamadas simultâneas (o efeito em
   * dobro do `StrictMode`) dividem uma retomada, porque o token de renovação só vale uma vez.
   */
  retomar(): Promise<void> {
    if (this.retomadaEmCurso) return this.retomadaEmCurso;
    const retomada: Promise<void> = this.retomarAgora().finally(() => {
      if (this.retomadaEmCurso === retomada) this.retomadaEmCurso = null;
    });
    this.retomadaEmCurso = retomada;
    return retomada;
  }

  private async retomarAgora(): Promise<void> {
    const renovacao = this.guarda.getItem(CHAVE_RENOVACAO);
    if (!renovacao) return this.mudar({ tipo: 'fora', erro: null });
    const geracao = this.geracao;
    try {
      const tokens = await this.api.renovar(renovacao);
      if (geracao !== this.geracao) return;
      // O token antigo já foi gasto: o novo é guardado antes da consulta da conta, para uma falha
      // passageira nela não deixar a aba com um token que não vale mais.
      this.guarda.setItem(CHAVE_RENOVACAO, tokens.refreshToken);
      await this.entrarCom(tokens.accessToken, tokens.refreshToken, geracao);
    } catch (erro) {
      if (geracao !== this.geracao) return;
      // Numa falha passageira, a sessão guardada continua valendo para a próxima tentativa.
      const recusado = recusouOToken(erro);
      if (recusado) this.guarda.removeItem(CHAVE_RENOVACAO);
      this.accessToken = null;
      this.mudar({ tipo: 'fora', erro: recusado ? null : erroDeEntrada(erro) });
    }
  }

  async entrar(email: string, senha: string): Promise<void> {
    // Entrar de novo encerra o que a sessão anterior ainda tinha em andamento.
    const geracao = this.novaGeracao();
    let respondida = false;
    try {
      const tokens = await this.api.login(email, senha);
      if (geracao !== this.geracao) return;
      respondida = true;
      // Guardado antes da consulta da conta: se ela falhar, tentar de novo retoma quem acabou de entrar,
      // nunca a sessão que estava antes na aba.
      this.guarda.setItem(CHAVE_RENOVACAO, tokens.refreshToken);
      await this.entrarCom(tokens.accessToken, tokens.refreshToken, geracao);
    } catch (erro) {
      if (geracao !== this.geracao) return;
      // Uma tentativa que a API respondeu (senha errada, por exemplo) encerra a sessão guardada: quem
      // está digitando pode não ser o dono dela. Sem resposta sobre a senha, ela fica.
      if (!respondida && !semVeredito(erro)) return this.sairLocalmente(erroDeEntrada(erro));
      this.accessToken = null;
      this.mudar({ tipo: 'fora', erro: erroDeEntrada(erro) });
    }
  }

  sair(): void { this.sairLocalmente(null); }

  private async entrarCom(accessToken: string, refreshToken: string, geracao: number): Promise<void> {
    const conta = await this.api.contaAtual(accessToken);
    if (geracao !== this.geracao) return;
    if (!temAcessoAoPainel(conta)) return this.sairLocalmente('sem-acesso');
    this.accessToken = accessToken;
    this.guarda.setItem(CHAVE_RENOVACAO, refreshToken);
    this.mudar({ tipo: 'dentro', conta });
  }

  /** Invalida tudo o que está em andamento: renovações de antes não são divididas com quem vem depois. */
  private novaGeracao(): number {
    this.retomadaEmCurso = null;
    this.renovacaoEmCurso = null;
    this.geracao += 1;
    return this.geracao;
  }

  private sairLocalmente(erro: ErroDeEntrada | null): void {
    this.novaGeracao();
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
    if (this.renovacaoEmCurso) return this.renovacaoEmCurso;
    const renovacao: Promise<string | null> = this.renovarAgora().finally(() => {
      if (this.renovacaoEmCurso === renovacao) this.renovacaoEmCurso = null;
    });
    this.renovacaoEmCurso = renovacao;
    return renovacao;
  }

  private async renovarAgora(): Promise<string | null> {
    const renovacao = this.guarda.getItem(CHAVE_RENOVACAO);
    if (!renovacao) { this.sairLocalmente(null); return null; }
    const geracao = this.geracao;
    try {
      const tokens = await this.api.renovar(renovacao);
      // A sessão acabou (ou outra conta entrou) durante a espera: esta resposta não vale mais nada.
      if (geracao !== this.geracao) return null;
      this.accessToken = tokens.accessToken;
      this.guarda.setItem(CHAVE_RENOVACAO, tokens.refreshToken);
      return tokens.accessToken;
    } catch (erro) {
      if (geracao !== this.geracao) return null;
      // Numa falha passageira a sessão continua: quem chamou mostra a falha e pode tentar de novo.
      if (!recusouOToken(erro)) throw erro;
      this.sairLocalmente(null);
      return null;
    }
  }
}
