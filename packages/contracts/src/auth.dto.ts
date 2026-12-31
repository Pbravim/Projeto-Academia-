export interface RegisterDto {
  email: string;
  password: string;
  name?: string;
}

export interface LoginDto {
  email: string;
  password: string;
}

export interface AuthTokensDto {
  accessToken: string;
  refreshToken: string;
}

/** `POST /auth/senha/esqueci`: a resposta (204) é a mesma com ou sem conta. */
export interface EsqueciSenhaDto {
  email: string;
}

/** `POST /auth/senha/redefinir`: 204; encerra todas as sessões da conta. */
export interface RedefinirSenhaDto {
  email: string;
  codigo: string;
  novaSenha: string;
}

/** `POST /auth/senha/trocar`: devolve `AuthTokensDto`; as sessões anteriores deixam de valer. */
export interface TrocarSenhaDto {
  senhaAtual: string;
  novaSenha: string;
}

/** `code` das recusas (400) das rotas de senha. */
export type CodigoErroSenha = 'CODIGO_SENHA_INVALIDO' | 'SENHA_ATUAL_INCORRETA';

export interface RefreshDto {
  refreshToken: string;
}
