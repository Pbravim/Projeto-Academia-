import type { SyncRequest } from '@academia/contracts';

import { guardadaVence, type Relogio, skip } from '../lww';
import { travarTabela } from '../trava';

import type { ApplyCtx } from './types';

export async function applyExercises(
  ctx: ApplyCtx,
  rows: SyncRequest['changes']['exercises'],
) {
  const { tx, userId, now, log } = ctx;
  if (rows.length > 0) await travarTabela(ctx, 'exercises');
  // Only custom exercises are user-owned; silently drop any row where isCustom is false
  // (client cannot create or modify global catalogue exercises).
  const customRows = rows.filter((r) => r.isCustom);
  const customIds = customRows.map((r) => r.id);

  const existing = customRows.length === 0 ? [] : await tx.exercise.findMany({
    where: { id: { in: customIds }, userId },
    select: { id: true, updatedAt: true, deletedAt: true },
  });
  const existingMap = new Map<string, Relogio>(
    existing.map((r: any) => [r.id, r]),
  );

  // Check if any custom row id exists in DB with a different owner (IDOR guard).
  // Also block writes to global catalogue entries (userId == null).
  const allCustomInDb = customRows.length === 0 ? [] : await tx.exercise.findMany({
    where: { id: { in: customIds } },
    select: { id: true, userId: true },
  });
  const globalCatalogueIds = new Set(
    allCustomInDb.filter((r: any) => r.userId === null).map((r: any) => r.id),
  );
  const allCustomInDbIds = new Set<string>(allCustomInDb.map((r: any) => r.id as string));
  const ownedCustomIds = new Set(existing.map((r: any) => r.id));
  const rejected = new Set<string>(
    [...allCustomInDbIds].filter((id) => !ownedCustomIds.has(id)),
  );
  skip(log, 'exercise', userId, rejected);

  for (const row of customRows) {
    if (rejected.has(row.id)) continue;
    // Skip any row that resolves to a global catalogue entry (extra safety net)
    if (globalCatalogueIds.has(row.id)) continue;

    if (guardadaVence(row, existingMap.get(row.id))) {
      // Só o carimbo, nunca a cópia lida (ver guardadaVence).
      await tx.exercise.updateMany({ where: { id: row.id, userId }, data: { serverUpdatedAt: now } });
      continue;
    }
    await tx.exercise.upsert({
      where: { id: row.id },
      create: {
        id: row.id, name: row.name, normalizedName: row.normalizedName,
        groupMuscle: row.groupMuscle, category: row.category,
        equipment: row.equipment, loadUnit: row.loadUnit,
        // Always force isCustom: true on create — never trust the client value
        isCustom: true, mediaOnline: row.mediaOnline,
        mediaLocal: row.mediaLocal, musculoAlvo: row.musculoAlvo,
        movementPattern: row.movementPattern, stabilizers: row.stabilizers,
        executionType: row.executionType, nameVariations: row.nameVariations,
        primaryEquipment: row.primaryEquipment, secondaryEquipment: row.secondaryEquipment,
        catalogVersion: row.catalogVersion, trackingType: row.trackingType,
        createdAt: row.createdAt, updatedAt: row.updatedAt,
        deletedAt: row.deletedAt, dirty: false, serverUpdatedAt: now,
        userId,
      },
      update: {
        name: row.name, normalizedName: row.normalizedName,
        groupMuscle: row.groupMuscle, category: row.category,
        equipment: row.equipment, loadUnit: row.loadUnit,
        // isCustom is intentionally omitted from updates — it must never change
        mediaOnline: row.mediaOnline,
        mediaLocal: row.mediaLocal, musculoAlvo: row.musculoAlvo,
        movementPattern: row.movementPattern, stabilizers: row.stabilizers,
        executionType: row.executionType, nameVariations: row.nameVariations,
        primaryEquipment: row.primaryEquipment, secondaryEquipment: row.secondaryEquipment,
        catalogVersion: row.catalogVersion, trackingType: row.trackingType,
        updatedAt: row.updatedAt, deletedAt: row.deletedAt,
        dirty: false, serverUpdatedAt: now,
      },
    });
    existingMap.set(row.id, row);
  }
}

export const mapExercise = (r: any) => ({
  id: r.id, name: r.name, normalizedName: r.normalizedName,
  groupMuscle: r.groupMuscle, category: r.category, equipment: r.equipment,
  loadUnit: r.loadUnit, isCustom: r.isCustom, mediaOnline: r.mediaOnline,
  mediaLocal: r.mediaLocal, musculoAlvo: r.musculoAlvo,
  movementPattern: r.movementPattern, stabilizers: r.stabilizers,
  executionType: r.executionType, nameVariations: r.nameVariations,
  primaryEquipment: r.primaryEquipment, secondaryEquipment: r.secondaryEquipment,
  catalogVersion: r.catalogVersion, trackingType: r.trackingType,
  createdAt: r.createdAt, updatedAt: r.updatedAt, deletedAt: r.deletedAt,
});
