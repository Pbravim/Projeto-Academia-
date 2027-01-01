/**
 * Sem rede, o `fetch` do React Native rejeita com `TypeError`; o do Expo (o global desde o SDK 57) rejeita com um
 * `FetchError`, que só herda de `Error` e começa a mensagem com "fetch failed: ". A classe não é exportada, por isso a
 * conferência é pela mensagem. Um pedido cancelado também não teve resposta.
 */
export function falhaDeRede(erro: unknown): boolean {
  if (erro instanceof TypeError) return true;
  return erro instanceof Error && (erro.name === 'AbortError' || erro.message.startsWith('fetch failed: '));
}
