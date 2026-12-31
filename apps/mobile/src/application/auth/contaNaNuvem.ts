import { type AuthSession, NotAuthenticatedError } from './AuthSession';

/** Contas excluídas no servidor cujos dados ainda não saíram deste aparelho (JSON, tabela `settings`). */
export const CHAVE_LIMPEZA_PENDENTE = 'conta.limpeza_pendente';

interface ContaExcluida { conta: string; email: string }

export interface ContaNaNuvem {
  /**
   * Exclui a conta no servidor e apaga deste aparelho o que era dela. Rejeita só enquanto nada foi excluído; depois
   * disso, uma falha no aparelho vira `limpezaPendente`, e a limpeza é retomada na próxima abertura do app.
   */
  excluir(senhaAtual: string): Promise<{ limpezaPendente: boolean }>;
  /** O JSON com tudo o que o servidor guarda da conta. */
  baixarDados(): Promise<string>;
  /** Entrega o arquivo pelo diálogo de compartilhar do sistema. */
  compartilharDados(conteudo: string, titulo: string): Promise<void>;
}

export interface ContaNaNuvemDependencies {
  sessao: Pick<AuthSession, 'email' | 'excluirConta' | 'exportarDados' | 'logout'>;
  /** De quem são os dados pessoais no aparelho, pela sessão (ver `donoDaSessao`). */
  donoDaSessao: () => string | null;
  ajustes: { getItem(chave: string): Promise<string | null>; setItem(chave: string, valor: string): Promise<void> };
  dados: { esquecer(conta: string, email: string): Promise<void> };
  arquivos: { esquecer(conta: string): void };
  compartilhar: (nomeArquivo: string, conteudo: string, titulo: string) => Promise<void>;
  registrarErro: (erro: unknown) => void;
  agora?: () => Date;
}

export function criarContaNaNuvem({
  sessao, donoDaSessao, ajustes, dados, arquivos, compartilhar, registrarErro, agora = () => new Date(),
}: ContaNaNuvemDependencies): ContaNaNuvem & { retomarLimpeza(): Promise<void> } {
  async function pendentes(): Promise<ContaExcluida[]> {
    const valor = await ajustes.getItem(CHAVE_LIMPEZA_PENDENTE);
    return valor ? JSON.parse(valor) as ContaExcluida[] : [];
  }
  const gravar = (contas: ContaExcluida[]) => ajustes.setItem(CHAVE_LIMPEZA_PENDENTE, contas.length ? JSON.stringify(contas) : '');

  /** Tudo aqui pode ser repetido: o que já saiu não faz falta na segunda vez. */
  async function limpar(excluida: ContaExcluida): Promise<boolean> {
    try {
      await dados.esquecer(excluida.conta, excluida.email);
      arquivos.esquecer(excluida.conta);
      await gravar((await pendentes()).filter(({ conta }) => conta !== excluida.conta));
      return true;
    } catch (erro) {
      registrarErro(erro);
      return false;
    }
  }

  return {
    async excluir(senhaAtual) {
      const conta = donoDaSessao();
      const { email } = sessao;
      if (!conta || !email) throw new NotAuthenticatedError();
      await sessao.excluirConta(senhaAtual);
      // Daqui em diante a conta não existe mais. A anotação vem antes de tudo: se o app fechar agora, ele sabe o que apagar.
      const excluida = { conta, email };
      await pendentes().then((contas) => gravar([...contas, excluida])).catch(registrarErro);
      // Sair antes de apagar: enquanto houver sessão, o aparelho adotaria para a conta o que fosse registrado.
      if (donoDaSessao() === conta) await sessao.logout(false).catch(registrarErro);
      return { limpezaPendente: !await limpar(excluida) };
    },

    baixarDados: () => sessao.exportarDados(),

    compartilharDados: (conteudo, titulo) =>
      compartilhar(`academia-dados-da-nuvem-${agora().toISOString().slice(0, 10)}.json`, conteudo, titulo),

    /** Na abertura do app: termina a limpeza que não deu certo ou foi interrompida. */
    async retomarLimpeza() {
      try {
        for (const excluida of await pendentes()) await limpar(excluida);
      } catch (erro) { registrarErro(erro); }
    },
  };
}
