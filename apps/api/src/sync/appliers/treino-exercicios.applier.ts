import type { SyncRequest } from '@academia/contracts';

import { guardadaVence, type Relogio, skip } from '../lww';
import { travarTabela } from '../trava';

import type { ApplyCtx } from './types';

export async function applyTreinoExercicios(
  ctx: ApplyCtx,
  rows: SyncRequest['changes']['treinoExercicios'],
) {
  const { tx, userId, now, log } = ctx;
  if (rows.length > 0) await travarTabela(ctx, 'treino_exercicios');
  // Validate parent ownership
  const treinoIds = [...new Set(rows.map((r) => r.treinoId))];
  const ownedTreinos = treinoIds.length === 0 ? [] : await tx.treino.findMany({
    where: { id: { in: treinoIds }, userId },
    select: { id: true },
  });
  const ownedTreinoIds = new Set(ownedTreinos.map((t: any) => t.id));
  const rejected = new Set<string>();
  for (const row of rows) {
    if (!ownedTreinoIds.has(row.treinoId)) rejected.add(row.id);
  }

  // Rows whose existing DB record sits under a treino of another user are also skipped
  const existingRows = rows.length === 0 ? [] : await tx.treinoExercicio.findMany({
    where: { id: { in: rows.map((r) => r.id) } },
    select: { id: true, treinoId: true },
  });
  for (const existing of existingRows) {
    if (!ownedTreinoIds.has(existing.treinoId)) rejected.add(existing.id);
  }
  skip(log, 'treinoExercicio', userId, rejected);

  const existing = rows.length === 0 ? [] : await tx.treinoExercicio.findMany({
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
      await tx.treinoExercicio.updateMany({ where: { id: row.id }, data: { serverUpdatedAt: now } });
      continue;
    }
    await tx.treinoExercicio.upsert({
      where: { id: row.id },
      create: {
        id: row.id, treinoId: row.treinoId, exercicioId: row.exercicioId,
        ordem: row.ordem, seriesRecomendadas: row.seriesRecomendadas,
        execucoesRecomendadas: row.execucoesRecomendadas,
        execucoesMaximas: row.execucoesMaximas, rirAlvo: row.rirAlvo,
        cargaPadrao: row.cargaPadrao,
        tempoDescansoSegundos: row.tempoDescansoSegundos, metodo: row.metodo,
        grupoId: row.grupoId,
        duracaoRecomendadaSegundos: row.duracaoRecomendadaSegundos,
        distanciaRecomendadaMetros: row.distanciaRecomendadaMetros,
        intensidadeRecomendada: row.intensidadeRecomendada,
        updatedAt: row.updatedAt,
        deletedAt: row.deletedAt, dirty: false, serverUpdatedAt: now,
      },
      update: {
        ordem: row.ordem, seriesRecomendadas: row.seriesRecomendadas,
        execucoesRecomendadas: row.execucoesRecomendadas,
        execucoesMaximas: row.execucoesMaximas, rirAlvo: row.rirAlvo,
        cargaPadrao: row.cargaPadrao,
        tempoDescansoSegundos: row.tempoDescansoSegundos, metodo: row.metodo,
        grupoId: row.grupoId,
        duracaoRecomendadaSegundos: row.duracaoRecomendadaSegundos,
        distanciaRecomendadaMetros: row.distanciaRecomendadaMetros,
        intensidadeRecomendada: row.intensidadeRecomendada,
        updatedAt: row.updatedAt,
        deletedAt: row.deletedAt, dirty: false, serverUpdatedAt: now,
      },
    });
    existingMap.set(row.id, row);
  }
}

export const mapTreinoExercicio = (r: any) => ({
  id: r.id, treinoId: r.treinoId, exercicioId: r.exercicioId, ordem: r.ordem,
  seriesRecomendadas: r.seriesRecomendadas, execucoesRecomendadas: r.execucoesRecomendadas,
  execucoesMaximas: r.execucoesMaximas ?? null, rirAlvo: r.rirAlvo ?? null,
  cargaPadrao: r.cargaPadrao, tempoDescansoSegundos: r.tempoDescansoSegundos,
  metodo: r.metodo, grupoId: r.grupoId,
  duracaoRecomendadaSegundos: r.duracaoRecomendadaSegundos,
  distanciaRecomendadaMetros: r.distanciaRecomendadaMetros,
  intensidadeRecomendada: r.intensidadeRecomendada,
  updatedAt: r.updatedAt ?? '', deletedAt: r.deletedAt,
});
