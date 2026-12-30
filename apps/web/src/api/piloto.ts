import type { Buscar } from './autorizado';
import { criarChamada } from './chamada';

export interface Liberacao {
  concedidoPor: string;
  concedidoEm: string;
  revogadoPor: string | null;
  revogadoEm: string | null;
}

export interface EstadoDoPiloto {
  userId: string;
  estadoCadastro: string | null;
  acessoLiberado: boolean;
  ultimaLiberacao: Liberacao | null;
}

export interface ContaDoPiloto extends EstadoDoPiloto {
  nome: string;
  numeroRegistro: string;
  conselhoRegional: string;
}

export interface ListaDoPiloto { contas: ContaDoPiloto[]; proximoCursor?: string }

export interface ApiDoPiloto {
  contas(cursor?: string): Promise<ListaDoPiloto>;
  liberar(userId: string): Promise<EstadoDoPiloto>;
  revogar(userId: string): Promise<EstadoDoPiloto>;
}

/** Rotas da equipe do piloto profissional. `buscar` já deve mandar o token. */
export function criarApiDoPiloto(baseUrl: string, buscar: Buscar): ApiDoPiloto {
  const { json } = criarChamada(`${baseUrl.replace(/\/+$/, '')}/piloto-profissional/equipe`, buscar);
  const conta = (userId: string) => `/${encodeURIComponent(userId)}`;
  return {
    contas: (cursor) => json<ListaDoPiloto>(cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''),
    liberar: (userId) => json<EstadoDoPiloto>(conta(userId), { method: 'PUT' }),
    revogar: (userId) => json<EstadoDoPiloto>(conta(userId), { method: 'DELETE' }),
  };
}
