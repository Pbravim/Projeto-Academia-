/** As mesmas regras que a API exige no cadastro, na redefinição e na troca. */
export const SENHA_MINIMA = 8;
/** Em bytes UTF-8, não em caracteres: é o que o hash da API considera. */
export const SENHA_MAXIMA = 72;

function bytesUtf8(texto: string): number {
  let total = 0;
  for (const letra of texto) {
    const ponto = letra.codePointAt(0)!;
    total += ponto < 0x80 ? 1 : ponto < 0x800 ? 2 : ponto < 0x10000 ? 3 : 4;
  }
  return total;
}

export function senhaNovaAceita(senha: string): boolean {
  return senha.length >= SENHA_MINIMA && bytesUtf8(senha) <= SENHA_MAXIMA;
}

/** Formato do código enviado por e-mail. */
export function codigoDeSenhaCompleto(codigo: string): boolean {
  return /^[a-f0-9]{24}$/i.test(codigo.trim());
}
