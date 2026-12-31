import type { Prisma } from '@prisma/client';

/**
 * A conta de um e-mail digitado por uma pessoa: o endereço exato ganha; sem ele, vale o que só difere nas
 * maiúsculas, se for um só. Login e recuperação de senha usam a mesma regra, para um não aceitar o que o outro recusa.
 */
export async function idPeloEmail(cliente: Pick<Prisma.TransactionClient, '$queryRaw'>, digitado: string): Promise<string | null> {
  const email = digitado.trim();
  const contas = await cliente.$queryRaw<{ id: string; email: string }[]>`
    SELECT id, email FROM users WHERE lower(email) = lower(${email}) ORDER BY email = ${email} DESC LIMIT 2`;
  const achada = contas.find((conta) => conta.email === email) ?? (contas.length === 1 ? contas[0] : undefined);
  return achada?.id ?? null;
}
