import type { SyncRequest } from '@academia/contracts';

import { guardadaVence, type Relogio, skip } from '../lww';

import type { ApplyCtx } from './types';

export async function applyRegistrosPeso(
  ctx: ApplyCtx,
  rows: SyncRequest['changes']['registrosPeso'],
) {
  const { tx, userId, now, log } = ctx;
  // Fetch only rows owned by this user
  const existing = rows.length === 0 ? [] : await tx.registroPeso.findMany({
    where: { id: { in: rows.map((r) => r.id) }, userId },
    select: { id: true, updatedAt: true, deletedAt: true },
  });
  const existingMap = new Map<string, Relogio>(
    existing.map((r: any) => [r.id, r]),
  );

  // Skip incoming ids that belong to a different user
  const allInDb = rows.length === 0 ? [] : await tx.registroPeso.findMany({
    where: { id: { in: rows.map((r) => r.id) } },
    select: { id: true },
  });
  const ownedIds = new Set(existing.map((r: any) => r.id));
  const rejected = new Set<string>(
    allInDb.map((r: any) => r.id).filter((id: string) => !ownedIds.has(id)),
  );
  skip(log, 'registroPeso', userId, rejected);

  for (const row of rows) {
    if (rejected.has(row.id)) continue;
    if (guardadaVence(row, existingMap.get(row.id))) {
      // Só o carimbo, nunca a cópia lida (ver guardadaVence).
      await tx.registroPeso.updateMany({ where: { id: row.id, userId }, data: { serverUpdatedAt: now } });
      continue;
    }
    await tx.registroPeso.upsert({
      where: { id: row.id },
      create: {
        id: row.id, pesoKg: row.pesoKg, dataRegistro: row.dataRegistro,
        observacao: row.observacao, createdAt: row.createdAt,
        updatedAt: row.updatedAt, deletedAt: row.deletedAt,
        dirty: false, serverUpdatedAt: now, userId,
      },
      update: {
        pesoKg: row.pesoKg, dataRegistro: row.dataRegistro,
        observacao: row.observacao, updatedAt: row.updatedAt,
        deletedAt: row.deletedAt, dirty: false, serverUpdatedAt: now,
      },
    });
    existingMap.set(row.id, row);
  }
}

export const mapRegistroPeso = (r: any) => ({
  id: r.id, pesoKg: r.pesoKg, dataRegistro: r.dataRegistro,
  observacao: r.observacao, createdAt: r.createdAt,
  updatedAt: r.updatedAt, deletedAt: r.deletedAt,
});
