import type { EsqueciSenhaDto, RedefinirSenhaDto } from '@academia/contracts';

import type { Buscar } from './autorizado';
import { criarChamada } from './chamada';

export interface ApiDeSenha {
  /** Dá certo mesmo sem conta com este e-mail: a API não diz se ele existe. */
  pedirCodigo(email: string): Promise<void>;
  redefinir(email: string, codigo: string, novaSenha: string): Promise<void>;
}

/** Rotas públicas: quem esqueceu a senha não tem sessão. */
export function criarApiDeSenha(baseUrl: string, buscar: Buscar = (url, init) => fetch(url, init)): ApiDeSenha {
  const { chamar } = criarChamada(`${baseUrl.replace(/\/+$/, '')}/auth/senha`, buscar);
  const enviar = async (caminho: string, corpo: EsqueciSenhaDto | RedefinirSenhaDto) => {
    await chamar(caminho, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  };
  return {
    pedirCodigo: (email) => enviar('/esqueci', { email }),
    redefinir: (email, codigo, novaSenha) => enviar('/redefinir', { email, codigo, novaSenha }),
  };
}
