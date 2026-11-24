import type { SyncRequest, TreinoSyncRow } from '@academia/contracts';

import { lwwUpdate, skip } from '../lww';

import type { ApplyCtx } from './types';

export async function applyTreinos(
  ctx: ApplyCtx,
  rows: SyncRequest['changes']['treinos'],
) {
  const { tx, userId, now, log } = ctx;
  // Fetch only rows owned by this user
  const existing: TreinoSyncRow[] = rows.length === 0 ? [] : await tx.treino.findMany({
    where: { id: { in: rows.map((r) => r.id) }, userId },
    select: {
      id: true, name: true, objetivo: true, arquivado: true,
      createdAt: true, updatedAt: true, deletedAt: true,
    },
  });
  const existingMap = new Map(existing.map((row) => [row.id, row]));

  // Skip incoming ids that belong to a different user
  const allInDb: Array<{ id: string }> = rows.length === 0 ? [] : await tx.treino.findMany({
    where: { id: { in: rows.map((r) => r.id) } },
    select: { id: true },
  });
  const ownedIds = new Set(existing.map((row) => row.id));
  const rejected = new Set<string>(
    allInDb.map((row) => row.id).filter((id) => !ownedIds.has(id)),
  );
  skip(log, 'treino', userId, rejected);

  for (const row of rows) {
    if (rejected.has(row.id)) continue;
    const current = existingMap.get(row.id);
    const winner = lwwUpdate(row, current);
    const arquivado = winner === row && typeof row.arquivado === 'boolean' ? row.arquivado : undefined;
    await tx.treino.upsert({
      where: { id: row.id },
      create: {
        id: winner.id, name: winner.name, objetivo: winner.objetivo,
        arquivado: winner.arquivado ?? false,
        createdAt: winner.createdAt, updatedAt: winner.updatedAt,
        deletedAt: winner.deletedAt, dirty: false, serverUpdatedAt: now,
        userId,
      },
      update: {
        name: winner.name, objetivo: winner.objetivo,
        ...(arquivado === undefined ? {} : { arquivado }),
        updatedAt: winner.updatedAt, deletedAt: winner.deletedAt,
        dirty: false, serverUpdatedAt: now,
      },
    });
    if (winner === row) existingMap.set(row.id, { ...row, arquivado: arquivado ?? current?.arquivado });
  }
}

export const mapTreino = (r: TreinoSyncRow): TreinoSyncRow => ({
  id: r.id, name: r.name, objetivo: r.objetivo,
  arquivado: r.arquivado,
  createdAt: r.createdAt, updatedAt: r.updatedAt, deletedAt: r.deletedAt,
});
