/**
 * Roda uma tarefa de cada vez. Um pedido que chega com outra rodando não se perde nem roda em
 * paralelo: vira uma única rodada extra, logo depois. A tarefa cuida dos próprios erros.
 */
export function umPorVez(tarefa: () => Promise<void>): () => void {
  let rodando = false;
  let pedidoDeNovo = false;
  const rodar = async () => {
    rodando = true;
    try {
      do {
        pedidoDeNovo = false;
        await tarefa().catch(() => undefined);
      } while (pedidoDeNovo);
    } finally {
      rodando = false;
    }
  };
  return () => {
    if (rodando) pedidoDeNovo = true;
    else void rodar();
  };
}
