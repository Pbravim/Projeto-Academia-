export interface DadosDaContaDependencies {
  sessao: {
    isAuthenticated(): boolean;
    readonly accountId: string | null;
    subscribe(ouvinte: () => void): () => void;
  };
  dados: {
    /** Deixa no aparelho, em uso, só os dados desta conta (`null` = sem conta). */
    acertar(conta: string | null): Promise<boolean>;
    /** De quem são os dados em uso: uma conta, `null` (sem conta) ou `undefined` (ainda não definido). */
    dono(): Promise<string | null | undefined>;
  };
  registrarErro: (erro: unknown) => void;
  /** Depois de uma falha (banco ocupado), em quanto tempo tentar de novo, e quantas vezes seguidas. */
  novaTentativa?: { esperaMs: number; vezes: number };
}

/** Os dados em uso no aparelho não são (ou não se sabe se são) da conta conectada: nada pode ser enviado. */
export class DadosDeOutraContaError extends Error {
  constructor() {
    super('dados_da_conta.nao_sao_da_conta_conectada');
  }
}

/**
 * Mantém os dados pessoais em uso no aparelho iguais aos de quem está usando o app. Toda mudança
 * de sessão (entrar, sair, trocar de conta) acerta os dados e só depois avisa as telas.
 *
 * Antes de a sessão salva ser lida, "sem conta" ainda não quer dizer que o aluno saiu: até lá só
 * uma conta conectada é levada em conta.
 */
export function criarDadosDaConta({ sessao, dados, registrarErro, novaTentativa = { esperaMs: 2000, vezes: 5 } }: DadosDaContaDependencies) {
  const ouvintes = new Set<() => void>();
  let lida = false;
  let falhasSeguidas = 0;
  /** Quem as telas viram por último: `undefined` antes do primeiro aviso. */
  let avisado: string | null | undefined;
  /** A última troca falhou: as telas ainda mostram os dados de quem saiu. */
  let pendente = false;

  const avisar = () => { for (const ouvinte of [...ouvintes]) ouvinte(); };

  async function acertarAgora(): Promise<'ok' | 'indefinido' | 'falhou'> {
    const conectado = sessao.isAuthenticated();
    const conta = sessao.accountId;
    // Uma conta já esteve conectada: daqui em diante, sem conta é mesmo sem conta.
    if (conectado && conta) lida = true;
    // Sessão ainda não lida, ou conta conectada que não se identifica: não dá para saber de quem são os dados.
    if ((!lida && !conectado) || (conectado && !conta)) return 'indefinido';
    try {
      const mudou = await dados.acertar(conta);
      falhasSeguidas = 0;
      // As telas só releem quando os dados em uso passaram a ser de outra pessoa: renovar o token
      // da mesma conta também notifica a sessão, e não pode fechar o que está aberto na tela.
      if (mudou || pendente || avisado !== conta) {
        pendente = false;
        avisado = conta;
        avisar();
      }
      return 'ok';
    } catch (erro) {
      registrarErro(erro);
      pendente = true;
      return 'falhou';
    }
  }

  async function acertarEAvisar(): Promise<void> {
    // A troca não aconteceu: enquanto isso os dados em uso são de quem saiu. Tenta de novo sozinho.
    if (await acertarAgora() === 'falhou' && (falhasSeguidas += 1) <= novaTentativa.vezes) {
      setTimeout(() => { void acertarEAvisar(); }, novaTentativa.esperaMs);
    }
  }

  sessao.subscribe(() => { void acertarEAvisar(); });

  return {
    /** A sessão salva foi lida (com ou sem conta): a partir daqui, sem conta é sem conta. */
    async sessaoLida(): Promise<void> {
      lida = true;
      await acertarEAvisar();
    },
    /**
     * Para quem vai enviar ou receber dados da conta (o backup): devolve a conta conectada, com a
     * garantia de que os dados em uso são dela.
     * @throws {DadosDeOutraContaError} sem conta identificada, ou a troca dos dados não aconteceu.
     */
    async garantir(): Promise<string> {
      const conta = sessao.accountId;
      if (!conta || await acertarAgora() !== 'ok' || sessao.accountId !== conta || await dados.dono() !== conta) throw new DadosDeOutraContaError();
      return conta;
    },
    /** Confere, sem mexer em nada, se os dados em uso são desta conta e se ela continua conectada. */
    async saoDe(conta: string): Promise<boolean> {
      return sessao.accountId === conta && await dados.dono() === conta;
    },
    /** Avisa quando quem usa o app mudou (entrou, saiu, trocou de conta), com os dados já acertados. */
    acompanhar(ouvinte: () => void): () => void {
      ouvintes.add(ouvinte);
      return () => { ouvintes.delete(ouvinte); };
    },
  };
}
