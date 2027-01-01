import type { SyncRequest } from '@academia/contracts';

import { guardadaVence, type Relogio, skip } from '../lww';
import { travarTabela } from '../trava';

import type { ApplyCtx } from './types';

export async function applySeriesRegistradas(
  ctx: ApplyCtx,
  rows: SyncRequest['changes']['seriesRegistradas'],
) {
  const { tx, userId, now, log } = ctx;
  if (rows.length > 0) await travarTabela(ctx, 'series_registradas');
  // Validate grandparent ownership via sessaoExercicio -> sessaoTreino
  const sessaoExercicioIds = [...new Set(rows.map((r) => r.sessaoExercicioId))];
  const ownedSessaoExercicios = sessaoExercicioIds.length === 0 ? [] : await tx.sessaoExercicio.findMany({
    where: { id: { in: sessaoExercicioIds }, sessaoTreino: { userId } },
    select: { id: true },
  });
  const ownedSessaoExercicioIds = new Set(ownedSessaoExercicios.map((s: any) => s.id));
  const rejected = new Set<string>();
  for (const row of rows) {
    if (!ownedSessaoExercicioIds.has(row.sessaoExercicioId)) rejected.add(row.id);
  }

  // Rows whose existing DB record sits under another user's sessaoExercicio are also skipped
  const existingRowsCheck = rows.length === 0 ? [] : await tx.serieRegistrada.findMany({
    where: { id: { in: rows.map((r) => r.id) } },
    select: { id: true, sessaoExercicioId: true },
  });
  for (const existing of existingRowsCheck) {
    if (!ownedSessaoExercicioIds.has(existing.sessaoExercicioId)) rejected.add(existing.id);
  }
  skip(log, 'serieRegistrada', userId, rejected);

  const existing = rows.length === 0 ? [] : await tx.serieRegistrada.findMany({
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
      await tx.serieRegistrada.updateMany({ where: { id: row.id }, data: { serverUpdatedAt: now } });
      continue;
    }
    await tx.serieRegistrada.upsert({
      where: { id: row.id },
      create: {
        id: row.id, sessaoExercicioId: row.sessaoExercicioId,
        tipoSerie: row.tipoSerie, ordem: row.ordem,
        cargaKg: row.cargaKg, repeticoes: row.repeticoes,
        duracaoSegundos: row.duracaoSegundos, distanciaMetros: row.distanciaMetros,
        intensidade: row.intensidade,
        observacao: row.observacao, createdAt: row.createdAt,
        updatedAt: row.updatedAt, deletedAt: row.deletedAt,
        dirty: false, serverUpdatedAt: now,
      },
      update: {
        tipoSerie: row.tipoSerie, ordem: row.ordem,
        cargaKg: row.cargaKg, repeticoes: row.repeticoes,
        duracaoSegundos: row.duracaoSegundos, distanciaMetros: row.distanciaMetros,
        intensidade: row.intensidade,
        observacao: row.observacao, updatedAt: row.updatedAt,
        deletedAt: row.deletedAt, dirty: false, serverUpdatedAt: now,
      },
    });
    existingMap.set(row.id, row);
  }
}

export const mapSerieRegistrada = (r: any) => ({
  id: r.id, sessaoExercicioId: r.sessaoExercicioId, tipoSerie: r.tipoSerie,
  ordem: r.ordem, cargaKg: r.cargaKg, repeticoes: r.repeticoes,
  duracaoSegundos: r.duracaoSegundos, distanciaMetros: r.distanciaMetros,
  intensidade: r.intensidade,
  observacao: r.observacao, createdAt: r.createdAt,
  updatedAt: r.updatedAt, deletedAt: r.deletedAt,
});
