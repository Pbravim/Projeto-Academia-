import type { CadastroProfissional } from '@prisma/client';

import { temAprovacao } from '../cadastro-profissional/revalidacao-cref';

/** A parte do cadastro que decide o acesso ao piloto. */
export type Aprovacao = Pick<CadastroProfissional, 'estado' | 'aprovadoEm'>;
export const selecionarAprovacao = { estado: true, aprovadoEm: true } as const;

/**
 * Com a liberação da equipe ativa, o cadastro ainda precisa ter sido aprovado e não estar recusado.
 * Fica fora do serviço do piloto para o `/auth/me` usar a mesma regra sem fechar ciclo de módulos.
 */
export function podeConsultarPiloto(cadastro: Aprovacao | null | undefined): boolean {
  return Boolean(cadastro && cadastro.estado !== 'RECUSADO' && temAprovacao(cadastro));
}
