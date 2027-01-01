import type { SyncRequest } from '@academia/contracts';

import { guardadaVence, type Relogio, skip } from '../lww';
import { travarTabela } from '../trava';

import type { ApplyCtx } from './types';

export async function applySessaoExercicios(
  ctx: ApplyCtx,
  rows: SyncRequest['changes']['sessaoExercicios'],
) {
  const { tx, userId, now, log } = ctx;
  if (rows.length > 0) await travarTabela(ctx, 'sessao_exercicios');
  // Validate parent ownership
  const sessaoTreinoIds = [...new Set(rows.map((r) => r.sessaoTreinoId))];
  const ownedSessoes = sessaoTreinoIds.length === 0 ? [] : await tx.sessaoTreino.findMany({
    where: { id: { in: sessaoTreinoIds }, userId },
    select: { id: true },
  });
  const ownedSessaoIds = new Set(ownedSessoes.map((s: any) => s.id));
  const rejected = new Set<string>();
  for (const row of rows) {
    if (!ownedSessaoIds.has(row.sessaoTreinoId)) rejected.add(row.id);
  }

  // Rows whose existing DB record sits under another user's sessaoTreino are also skipped
  const existingRowsCheck = rows.length === 0 ? [] : await tx.sessaoExercicio.findMany({
    where: { id: { in: rows.map((r) => r.id) } },
    select: { id: true, sessaoTreinoId: true },
  });
  for (const existing of existingRowsCheck) {
    if (!ownedSessaoIds.has(existing.sessaoTreinoId)) rejected.add(existing.id);
  }
  skip(log, 'sessaoExercicio', userId, rejected);

  const existing = rows.length === 0 ? [] : await tx.sessaoExercicio.findMany({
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
      await tx.sessaoExercicio.updateMany({ where: { id: row.id }, data: { serverUpdatedAt: now } });
      continue;
    }
    await tx.sessaoExercicio.upsert({
      where: { id: row.id },
      create: {
        id: row.id, sessaoTreinoId: row.sessaoTreinoId,
        exercicioId: row.exercicioId, ordem: row.ordem,
        nomeSnapshot: row.nomeSnapshot, grupoMuscularSnapshot: row.grupoMuscularSnapshot,
        categoriaSnapshot: row.categoriaSnapshot, equipamentoSnapshot: row.equipamentoSnapshot,
        musculoAlvoSnapshot: row.musculoAlvoSnapshot, nomeOriginalSnapshot: row.nomeOriginalSnapshot,
        movementPatternSnapshot: row.movementPatternSnapshot,
        realizado: row.realizado, seriesRecomendadas: row.seriesRecomendadas,
        execucoesRecomendadas: row.execucoesRecomendadas,
        execucoesMaximas: row.execucoesMaximas, rirAlvo: row.rirAlvo,
        cargaPadrao: row.cargaPadrao,
        tempoDescansoSegundos: row.tempoDescansoSegundos, metodo: row.metodo,
        grupoId: row.grupoId, substituidoPorExercicioId: row.substituidoPorExercicioId,
        substituicaoMotivo: row.substituicaoMotivo,
        trackingTypeSnapshot: row.trackingTypeSnapshot,
        duracaoRecomendadaSegundos: row.duracaoRecomendadaSegundos,
        distanciaRecomendadaMetros: row.distanciaRecomendadaMetros,
        intensidadeRecomendada: row.intensidadeRecomendada,
        createdAt: row.createdAt, updatedAt: row.updatedAt,
        deletedAt: row.deletedAt, dirty: false, serverUpdatedAt: now,
      },
      update: {
        // Trocar o exercício durante a sessão mantém a linha e muda tudo o que o identifica (#268).
        exercicioId: row.exercicioId, ordem: row.ordem,
        nomeSnapshot: row.nomeSnapshot, grupoMuscularSnapshot: row.grupoMuscularSnapshot,
        categoriaSnapshot: row.categoriaSnapshot, equipamentoSnapshot: row.equipamentoSnapshot,
        musculoAlvoSnapshot: row.musculoAlvoSnapshot, nomeOriginalSnapshot: row.nomeOriginalSnapshot,
        realizado: row.realizado,
        movementPatternSnapshot: row.movementPatternSnapshot,
        seriesRecomendadas: row.seriesRecomendadas, execucoesRecomendadas: row.execucoesRecomendadas,
        execucoesMaximas: row.execucoesMaximas, rirAlvo: row.rirAlvo,
        cargaPadrao: row.cargaPadrao, tempoDescansoSegundos: row.tempoDescansoSegundos,
        metodo: row.metodo, grupoId: row.grupoId,
        substituidoPorExercicioId: row.substituidoPorExercicioId,
        substituicaoMotivo: row.substituicaoMotivo,
        trackingTypeSnapshot: row.trackingTypeSnapshot,
        duracaoRecomendadaSegundos: row.duracaoRecomendadaSegundos,
        distanciaRecomendadaMetros: row.distanciaRecomendadaMetros,
        intensidadeRecomendada: row.intensidadeRecomendada,
        updatedAt: row.updatedAt, deletedAt: row.deletedAt,
        dirty: false, serverUpdatedAt: now,
      },
    });
    existingMap.set(row.id, row);
  }
}

export const mapSessaoExercicio = (r: any) => ({
  id: r.id, sessaoTreinoId: r.sessaoTreinoId, exercicioId: r.exercicioId,
  ordem: r.ordem, nomeSnapshot: r.nomeSnapshot,
  grupoMuscularSnapshot: r.grupoMuscularSnapshot, categoriaSnapshot: r.categoriaSnapshot,
  equipamentoSnapshot: r.equipamentoSnapshot, musculoAlvoSnapshot: r.musculoAlvoSnapshot,
  nomeOriginalSnapshot: r.nomeOriginalSnapshot,
  movementPatternSnapshot: r.movementPatternSnapshot ?? null,
  realizado: r.realizado,
  seriesRecomendadas: r.seriesRecomendadas, execucoesRecomendadas: r.execucoesRecomendadas,
  execucoesMaximas: r.execucoesMaximas ?? null, rirAlvo: r.rirAlvo ?? null,
  cargaPadrao: r.cargaPadrao, tempoDescansoSegundos: r.tempoDescansoSegundos,
  metodo: r.metodo, grupoId: r.grupoId,
  substituidoPorExercicioId: r.substituidoPorExercicioId, substituicaoMotivo: r.substituicaoMotivo,
  trackingTypeSnapshot: r.trackingTypeSnapshot,
  duracaoRecomendadaSegundos: r.duracaoRecomendadaSegundos,
  distanciaRecomendadaMetros: r.distanciaRecomendadaMetros,
  intensidadeRecomendada: r.intensidadeRecomendada,
  createdAt: r.createdAt, updatedAt: r.updatedAt, deletedAt: r.deletedAt,
});
