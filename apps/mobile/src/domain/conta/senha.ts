/** As mesmas regras que a API exige no cadastro, na redefinição e na troca. */
export const SENHA_MINIMA = 8;
export const SENHA_MAXIMA = 72;

export function senhaNovaAceita(senha: string): boolean {
  return senha.length >= SENHA_MINIMA && senha.length <= SENHA_MAXIMA;
}

/** Formato do código enviado por e-mail. */
export function codigoDeSenhaCompleto(codigo: string): boolean {
  return /^[a-f0-9]{24}$/i.test(codigo.trim());
}
