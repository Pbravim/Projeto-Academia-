import type { SyncRequest } from '@academia/contracts';

import { lwwUpdate, skip } from '../lww';
import { travarTabela } from '../trava';

import type { ApplyCtx } from './types';

type Linha = NonNullable<SyncRequest['changes']['medidasCorporais']>[number];

export async function applyMedidasCorporais(
  ctx: ApplyCtx,
  rows: NonNullable<SyncRequest['changes']['medidasCorporais']>,
) {
  if (rows.length === 0) return;
  const { tx, userId, now, log } = ctx;
  await travarTabela(ctx, 'medidas_corporais');
  const ids = rows.map((r) => r.id);
  // A linha inteira, não só os carimbos: quando a versão guardada vence, é ela
  // que volta para o upsert, e o Prisma valida o `create` mesmo ao atualizar.
  const noBanco: (Linha & { userId: string })[] = await tx.medidaCorporal.findMany({ where: { id: { in: ids } } });
  const daConta = new Map<string, Linha>(noBanco.filter((r) => r.userId === userId).map((r) => [r.id, r]));
  // Id que já pertence a outra conta nunca é sobrescrito.
  const rejeitadas = new Set(noBanco.filter((r) => r.userId !== userId).map((r) => r.id));
  skip(log, 'medidaCorporal', userId, rejeitadas);

  for (const row of rows) {
    if (rejeitadas.has(row.id)) continue;
    const winner: Linha = lwwUpdate<Linha>(row, daConta.get(row.id));
    await tx.medidaCorporal.upsert({
      where: { id: row.id },
      create: {
        id: winner.id, dataRegistro: winner.dataRegistro, valores: winner.valores,
        observacao: winner.observacao, createdAt: winner.createdAt,
        updatedAt: winner.updatedAt, deletedAt: winner.deletedAt,
        dirty: false, serverUpdatedAt: now, userId,
      },
      update: {
        dataRegistro: winner.dataRegistro, valores: winner.valores,
        observacao: winner.observacao, updatedAt: winner.updatedAt,
        deletedAt: winner.deletedAt, dirty: false, serverUpdatedAt: now,
      },
    });
    daConta.set(row.id, winner);
  }
}

export const mapMedidaCorporal = (r: any) => ({
  id: r.id, dataRegistro: r.dataRegistro, valores: r.valores,
  observacao: r.observacao, createdAt: r.createdAt,
  updatedAt: r.updatedAt, deletedAt: r.deletedAt,
});
