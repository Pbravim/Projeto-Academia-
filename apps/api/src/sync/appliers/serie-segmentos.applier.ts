import type { SyncRequest } from '@academia/contracts';

import { guardadaVence, type Relogio, skip } from '../lww';
import { travarTabela } from '../trava';

import type { ApplyCtx } from './types';

export async function applySerieSegmentos(
  ctx: ApplyCtx,
  rows: NonNullable<SyncRequest['changes']['serieSegmentos']>,
) {
  const { tx, userId, now, log } = ctx;
  if (rows.length > 0) await travarTabela(ctx, 'serie_segmentos');
  // Validate great-grandparent ownership via serieRegistrada -> sessaoExercicio -> sessaoTreino
  const serieIds = [...new Set(rows.map((r) => r.serieId))];
  const ownedSeries = serieIds.length === 0 ? [] : await tx.serieRegistrada.findMany({
    where: { id: { in: serieIds }, sessaoExercicio: { sessaoTreino: { userId } } },
    select: { id: true },
  });
  const ownedSerieIds = new Set(ownedSeries.map((s: any) => s.id));
  const rejected = new Set<string>();
  for (const row of rows) {
    if (!ownedSerieIds.has(row.serieId)) rejected.add(row.id);
  }

  // Rows whose existing DB record sits under another user's série are also skipped
  const existingRowsCheck = rows.length === 0 ? [] : await tx.serieSegmento.findMany({
    where: { id: { in: rows.map((r) => r.id) } },
    select: { id: true, serieId: true },
  });
  for (const existing of existingRowsCheck) {
    if (!ownedSerieIds.has(existing.serieId)) rejected.add(existing.id);
  }
  skip(log, 'serieSegmento', userId, rejected);

  const existing = rows.length === 0 ? [] : await tx.serieSegmento.findMany({
    where: { id: { in: rows.map((r) => r.id) } },
    select: { id: true, updatedAt: true, deletedAt: true },
  });
  const existingMap = new Map<string, Relogio>(
    existing.map((r: any) => [r.id, r]),
  );
  for (const row of rows) {
    if (rejected.has(row.id)) continue;
    if (guardadaVence(row, existingMap.get(row.id))) {
      // Só o carimbo, nunca a cópia lida (ver guardadaVence).
      await tx.serieSegmento.updateMany({ where: { id: row.id }, data: { serverUpdatedAt: now } });
      continue;
    }
    await tx.serieSegmento.upsert({
      where: { id: row.id },
      create: {
        id: row.id, serieId: row.serieId, ordem: row.ordem,
        cargaKg: row.cargaKg, repeticoes: row.repeticoes,
        descansoSegundos: row.descansoSegundos,
        createdAt: row.createdAt, updatedAt: row.updatedAt,
        deletedAt: row.deletedAt, dirty: false, serverUpdatedAt: now,
      },
      update: {
        ordem: row.ordem, cargaKg: row.cargaKg, repeticoes: row.repeticoes,
        descansoSegundos: row.descansoSegundos,
        updatedAt: row.updatedAt, deletedAt: row.deletedAt,
        dirty: false, serverUpdatedAt: now,
      },
    });
    existingMap.set(row.id, row);
  }
}

export const mapSerieSegmento = (r: any) => ({
  id: r.id, serieId: r.serieId, ordem: r.ordem,
  cargaKg: r.cargaKg, repeticoes: r.repeticoes, descansoSegundos: r.descansoSegundos,
  createdAt: r.createdAt, updatedAt: r.updatedAt, deletedAt: r.deletedAt,
});
