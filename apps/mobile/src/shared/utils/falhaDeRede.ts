/**
 * Sem rede, o `fetch` do React Native rejeita com `TypeError`; o do Expo (o global desde o SDK 57) rejeita com um
 * `FetchError`, que só herda de `Error` e começa a mensagem com "fetch failed: ". A classe não é exportada, por isso a
 * conferência é pela mensagem.
 *
 * O mesmo prefixo cobre todo pedido que não chegou a ter resposta, inclusive certificado inválido e endereço errado: o
 * texto depois dele vem do sistema e não dá para separar os casos. Aceito assim porque, para quem usa, o efeito é o de
 * estar sem rede. Um `AbortError` fica de fora: cancelar não é falta de rede, e quem cancela por prazo sabe disso.
 */
export function falhaDeRede(erro: unknown): boolean {
  if (erro instanceof TypeError) return true;
  return erro instanceof Error && erro.message.startsWith('fetch failed: ');
}
