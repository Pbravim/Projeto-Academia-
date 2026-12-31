/** Contas com alguma pendência neste aparelho (JSON, tabela `settings`). */
export const CHAVE_LIMPEZA_PENDENTE = 'conta.limpeza_pendente';

export interface ContaAnotada {
  conta: string;
  email: string;
  /**
   * - `pedida`: a exclusão foi enviada e ainda não se sabe se o servidor a fez;
   * - `recusada`: o servidor encerrou a sessão, e pode ser que a conta tenha sido excluída em outro aparelho;
   * - ausente: o servidor confirmou a exclusão (204), e falta apagar daqui o que era dela. Só isto autoriza limpar sem
   *   perguntar e encerrar a sessão; a escolha da pessoa de apagar não muda a situação.
   */
  situacao?: 'pedida' | 'recusada';
}

interface Ajustes { getItem(chave: string): Promise<string | null>; setItem(chave: string, valor: string): Promise<void> }

/** A lista tem no máximo uma anotação por conta. As mudanças rodam uma de cada vez, para uma não desfazer a outra. */
export function criarContasNoAparelho(ajustes: Ajustes) {
  let fila: Promise<unknown> = Promise.resolve();

  async function ler(): Promise<ContaAnotada[]> {
    const valor = await ajustes.getItem(CHAVE_LIMPEZA_PENDENTE);
    return valor ? JSON.parse(valor) as ContaAnotada[] : [];
  }
  function mudar(conta: string, nova: (atual: ContaAnotada | undefined) => ContaAnotada | undefined): Promise<void> {
    const rodada = fila.then(async () => {
      const contas = await ler();
      const atual = contas.find((item) => item.conta === conta);
      const depois = nova(atual);
      if (depois === atual) return;
      const lista = [...contas.filter((item) => item !== atual), ...(depois ? [depois] : [])];
      await ajustes.setItem(CHAVE_LIMPEZA_PENDENTE, lista.length ? JSON.stringify(lista) : '');
    });
    fila = rodada.catch(() => undefined);
    return rodada;
  }
  return { ler, mudar };
}
