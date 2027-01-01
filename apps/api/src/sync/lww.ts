import type { Logger } from '@nestjs/common';

// Uma linha rejeitada (id colidindo com linha de outro usuário, pai não
// possuído) é PULADA com log em vez de abortar a transação: um throw aqui
// envenenava a conta — o dirty nunca limpava no mobile e todo sync futuro
// falhava com o mesmo erro, sem remédio na UI.
export function skip(logger: Logger, table: string, userId: string, ids: Iterable<string>) {
  const list = [...ids];
  if (list.length === 0) return;
  logger.warn(
    `sync: skipping ${list.length} ${table} row(s) not owned by user ${userId}: ${list.join(', ')}`,
  );
}

export interface Relogio { updatedAt: string | null; deletedAt: string | null }

// Quando a guardada vence, o applier grava só `serverUpdatedAt`: basta para o pull (que relê o
// banco na mesma transação) devolvê-la ao aparelho atrasado. Regravar a cópia lida apagaria a
// edição que outro aparelho tivesse confirmado entre a leitura e a escrita.
export function guardadaVence(incoming: Relogio, guardada: Relogio | undefined): boolean {
  return guardada !== undefined && lwwTime(incoming) < lwwTime(guardada);
}

// `existing` precisa ter todos os campos que o chamador grava: quando a guardada vence, é ela que
// vai para o upsert, e o Prisma valida o `create` mesmo ao atualizar. Linha parcial derrubava o
// sync inteiro com PrismaClientValidationError (issue #221).
export function lwwUpdate<T extends Relogio>(incoming: T, existing: T | undefined): T {
  return existing && guardadaVence(incoming, existing) ? existing : incoming;
}

// Effective LWW timestamp: deletes carry their time in deletedAt (updatedAt may lag),
// so the row's logical clock is the max of the two. ISO-8601 compares lexicographically.
export function lwwTime(row: Relogio): string {
  const updated = row.updatedAt ?? '';
  const deleted = row.deletedAt ?? '';
  return updated >= deleted ? updated : deleted;
}
