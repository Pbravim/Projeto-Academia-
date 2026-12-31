import type { ApiDeAlunos } from '../../api/alunos';
import { ErroDaApi } from '../../api/cliente';

export const DEIXOU_DE_COMPARTILHAR = 'O aluno deixou de compartilhar este item.';

/** 404 num item concedido é revogação: troca a mensagem e avisa quem mostra a lista. */
export async function conferirRevogacao<T>(pedido: Promise<T>, aoRevogar: () => void): Promise<T> {
  try {
    return await pedido;
  } catch (erro) {
    if (!(erro instanceof ErroDaApi && erro.status === 404)) throw erro;
    aoRevogar();
    throw new ErroDaApi(404, DEIXOU_DE_COMPARTILHAR);
  }
}

export const lerCompartilhada = (api: ApiDeAlunos, vinculoId: string, id: string, aoRevogar: () => void) =>
  conferirRevogacao(api.avaliacaoCompartilhada(vinculoId, id), aoRevogar);
