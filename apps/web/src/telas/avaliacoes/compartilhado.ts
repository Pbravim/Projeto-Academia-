import type { PaginaItensCompartilhados } from '@academia/contracts';

import { ErroDaApi } from '../../api/cliente';

export const DEIXOU_DE_COMPARTILHAR = 'O aluno deixou de compartilhar este item.';

export interface Revogacao {
  /** Relê a lista; `true` = o item não está mais concedido (e já saiu da tela). */
  conferir: (chave: string) => Promise<boolean>;
  sucesso: () => void;
}

/**
 * Lê um item concedido. Um 404 só é tratado como revogação se a releitura da lista funcionar e o item
 * não estiver nela; senão (vínculo encerrado, por exemplo) fica o motivo que a API deu.
 */
export async function lerConcedido<T>(pedido: Promise<T>, chave: string, revogacao: Revogacao): Promise<T> {
  try {
    const resultado = await pedido;
    revogacao.sucesso();
    return resultado;
  } catch (erro) {
    if (erro instanceof ErroDaApi && erro.status === 404 && (await revogacao.conferir(chave))) {
      throw new ErroDaApi(404, DEIXOU_DE_COMPARTILHAR);
    }
    throw erro;
  }
}

/** Procura o item em todas as páginas. Se a leitura falhar, não dá para afirmar que ele saiu. */
export async function itemSumiu(ler: (cursor?: string) => Promise<PaginaItensCompartilhados>, chave: string): Promise<boolean> {
  try {
    const vistos = new Set<string>();
    let cursor: string | undefined;
    do {
      const pagina = await ler(cursor);
      if (pagina.itens.some((item) => `${item.tipo}/${item.id}` === chave)) return false;
      cursor = pagina.proximoCursor ?? undefined;
      if (cursor && vistos.has(cursor)) return false;
      if (cursor) vistos.add(cursor);
    } while (cursor);
    return true;
  } catch {
    return false;
  }
}
