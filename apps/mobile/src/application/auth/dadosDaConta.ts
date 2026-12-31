export interface DadosDaContaDependencies {
  sessao: {
    isAuthenticated(): boolean;
    readonly accountId: string | null;
    subscribe(ouvinte: () => void): () => void;
  };
  /** Deixa no aparelho, em uso, só os dados desta conta (`null` = sem conta). */
  acertar: (conta: string | null) => Promise<boolean>;
  registrarErro: (erro: unknown) => void;
}

/**
 * Mantém os dados pessoais em uso no aparelho iguais aos de quem está usando o app. Toda mudança
 * de sessão (entrar, sair, trocar de conta) acerta os dados e só depois avisa as telas.
 *
 * Antes de a sessão salva ser lida, "sem conta" ainda não quer dizer que o aluno saiu: até lá só
 * uma conta conectada é levada em conta.
 */
export function criarDadosDaConta({ sessao, acertar, registrarErro }: DadosDaContaDependencies) {
  const ouvintes = new Set<() => void>();
  let lida = false;

  async function acertarAgora(): Promise<void> {
    const conectado = sessao.isAuthenticated();
    const conta = sessao.accountId;
    // Sessão ainda não lida, ou conta conectada que não se identifica: não dá para saber de quem são os dados.
    if ((!lida && !conectado) || (conectado && !conta)) return;
    try {
      await acertar(conta);
    } catch (erro) {
      registrarErro(erro);
    }
  }

  sessao.subscribe(() => {
    void acertarAgora().then(() => { for (const ouvinte of [...ouvintes]) ouvinte(); });
  });

  return {
    /** A sessão salva foi lida (com ou sem conta): a partir daqui, sem conta é sem conta. */
    async sessaoLida(): Promise<void> {
      lida = true;
      await acertarAgora();
    },
    /** Para quem vai ler ou enviar dados agora (o backup): garante que são os da conta atual. */
    acertar: acertarAgora,
    /** Avisa depois de cada mudança de sessão, com os dados já acertados. */
    acompanhar(ouvinte: () => void): () => void {
      ouvintes.add(ouvinte);
      return () => { ouvintes.delete(ouvinte); };
    },
  };
}
