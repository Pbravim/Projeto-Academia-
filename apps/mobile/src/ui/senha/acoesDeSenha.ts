import type { AuthSession } from '../../application/auth/AuthSession';

export type SessaoComSenha = Pick<AuthSession, 'pedirCodigoDeSenha' | 'redefinirSenha' | 'trocarSenha'>;

export interface AcoesDeSenha {
  pedirCodigo: (email: string) => Promise<void>;
  redefinir: (email: string, codigo: string, novaSenha: string) => Promise<void>;
  trocar: (senhaAtual: string, novaSenha: string) => Promise<void>;
}

/** Sem os métodos na sessão, as telas não oferecem recuperar nem trocar a senha. */
export function acoesDeSenha(sessao: Partial<SessaoComSenha>): AcoesDeSenha | undefined {
  if (!sessao.pedirCodigoDeSenha || !sessao.redefinirSenha || !sessao.trocarSenha) return undefined;
  const completa = sessao as SessaoComSenha;
  return {
    pedirCodigo: (email) => completa.pedirCodigoDeSenha(email),
    redefinir: (email, codigo, novaSenha) => completa.redefinirSenha(email, codigo, novaSenha),
    trocar: (senhaAtual, novaSenha) => completa.trocarSenha(senhaAtual, novaSenha),
  };
}
