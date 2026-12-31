import type { CodigoErroSenha } from '@academia/contracts';

import { AuthApiError } from '../../infrastructure/auth/AuthApiClient';

import { NotAuthenticatedError } from './AuthSession';

export type FalhaDeSenha = 'codigoInvalido' | 'senhaAtual' | 'dadosInvalidos' | 'muitasTentativas' | 'sessaoEncerrada' | 'semResposta' | 'servidor';

const RECUSAS: Record<CodigoErroSenha, FalhaDeSenha> = {
  CODIGO_SENHA_INVALIDO: 'codigoInvalido',
  SENHA_ATUAL_INCORRETA: 'senhaAtual',
};

/** O que dizer a quem está recuperando ou trocando a senha. */
export function falhaDeSenha(erro: unknown): FalhaDeSenha {
  if (erro instanceof NotAuthenticatedError) return 'servidor';
  if (!(erro instanceof AuthApiError)) return 'semResposta';
  if (erro.status === 400) return RECUSAS[erro.code as CodigoErroSenha] ?? 'dadosInvalidos';
  // Só a troca usa sessão. A API recusa a que é anterior à última mudança de senha.
  if (erro.status === 401) return 'sessaoEncerrada';
  return erro.status === 429 ? 'muitasTentativas' : 'servidor';
}
