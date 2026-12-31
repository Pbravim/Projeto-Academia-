import type { Prisma } from '@prisma/client';

export interface ContaTravada { id: string; email: string; password: string; senhaAlteradaEm: Date | null }

/**
 * Trava a conta até o fim da transação. Login, renovação, redefinição e troca de senha passam por aqui ANTES de
 * tocar nos tokens: é o que impede uma sessão de nascer no meio da mudança de senha, e a ordem única evita impasse.
 * `NO KEY`: não disputa com as gravações de outras tabelas que só referenciam a conta (o sync, por exemplo).
 */
export async function travarConta(tx: Pick<Prisma.TransactionClient, '$queryRaw'>, id: string): Promise<ContaTravada | null> {
  const [conta] = await tx.$queryRaw<ContaTravada[]>`
    SELECT id, email, password, senha_alterada_em AS "senhaAlteradaEm" FROM users WHERE id = ${id} FOR NO KEY UPDATE`;
  return conta ?? null;
}
