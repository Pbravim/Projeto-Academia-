/** Código curto de treino compartilhado: o mesmo alfabeto do servidor, sem 0, 1, I, L e O. */
const FORMATO = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/;
const PREFIXO_DO_LINK = 'academia://treino#codigo=';
/** O esquema pode chegar em maiúsculas e o host com barra; host e caminho diferentes são recusados. */
const LINK_RECEBIDO = /^[Aa][Cc][Aa][Dd][Ee][Mm][Ii][Aa]:\/\/treino\/?#codigo=([^&]*)(?:&.*)?$/;
const TAMANHO_MAXIMO_DIGITADO = 20;

/** Aceita minúsculas, espaços e hífens; `null` quando não é um código. */
export function normalizarCodigo(texto: string): string | null {
  const codigo = texto.replace(/[\s-]/g, '').toUpperCase();
  return FORMATO.test(codigo) ? codigo : null;
}

/** XXXX-XXXX, para ler e ditar. */
export function formatarCodigo(codigo: string): string {
  return `${codigo.slice(0, 4)}-${codigo.slice(4)}`;
}

/** O link leva somente o código. */
export function linkDoCodigo(codigo: string): string {
  return `${PREFIXO_DO_LINK}${codigo}`;
}

/**
 * O código de um link de treino; `null` quando o endereço é de outra coisa. Um código malformado
 * volta como veio (cortado), para o campo mostrar o que há de errado.
 */
export function codigoDoLink(url: string | null): string | null {
  const recebido = url?.match(LINK_RECEBIDO)?.[1];
  if (recebido === undefined) return null;
  return normalizarCodigo(recebido) ?? (recebido.slice(0, TAMANHO_MAXIMO_DIGITADO) || null);
}
