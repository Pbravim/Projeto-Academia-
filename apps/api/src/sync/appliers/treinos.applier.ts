import type { SyncRequest, TreinoSyncRow } from '@academia/contracts';

import { lwwUpdate, skip } from '../lww';
import { travarTabela } from '../trava';

import type { ApplyCtx } from './types';

export async function applyTreinos(
  ctx: ApplyCtx,
  rows: SyncRequest['changes']['treinos'],
) {
  const { tx, userId, now, log } = ctx;
  if (rows.length > 0) await travarTabela(ctx, 'treinos');
  // Fetch only rows owned by this user
  const existing: TreinoSyncRow[] = rows.length === 0 ? [] : await tx.treino.findMany({
    where: { id: { in: rows.map((r) => r.id) }, userId },
    select: {
      id: true, name: true, objetivo: true,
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
    const enviaArquivamento = typeof row.arquivado === 'boolean' && typeof row.arquivamentoVersao === 'number'
      && typeof row.arquivamentoOrigem === 'string' && typeof row.arquivamentoNumero === 'number';
    const fichaMudou = !current || row.updatedAt !== current.updatedAt || row.deletedAt !== current.deletedAt
      || row.name !== current.name || row.objetivo !== current.objetivo;
    if (!enviaArquivamento || (winner === row && fichaMudou)) {
      await tx.treino.upsert({
        where: { id: row.id },
        create: {
          id: winner.id, name: winner.name, objetivo: winner.objetivo,
          createdAt: winner.createdAt, updatedAt: winner.updatedAt,
          deletedAt: winner.deletedAt, dirty: false, serverUpdatedAt: now,
          userId,
        },
        update: {
          name: winner.name, objetivo: winner.objetivo,
          updatedAt: winner.updatedAt, deletedAt: winner.deletedAt,
          dirty: false, serverUpdatedAt: now,
        },
      });
      existingMap.set(row.id, winner);
    }

    if (enviaArquivamento) {
      // A origem que já gravou pode enviar sua próxima ação mesmo se perdeu a resposta anterior.
      const alterados = await tx.treino.updateMany({
        where: {
          id: row.id, userId,
          OR: [
            { arquivamentoVersao: row.arquivamentoVersao },
            { arquivamentoOrigem: row.arquivamentoOrigem, arquivamentoNumero: { lt: row.arquivamentoNumero } },
          ],
        },
        data: {
          arquivado: row.arquivado, arquivamentoVersao: { increment: 1 }, serverUpdatedAt: now,
          arquivamentoOrigem: row.arquivamentoOrigem, arquivamentoNumero: row.arquivamentoNumero,
        },
      });
      if (alterados.count === 0) {
        // Reenvia o estado vencedor mesmo se o cursor já passou pela última gravação.
        await tx.treino.updateMany({ where: { id: row.id, userId }, data: { serverUpdatedAt: now } });
      }
    }
  }
}

export const mapTreino = (r: TreinoSyncRow): TreinoSyncRow => ({
  id: r.id, name: r.name, objetivo: r.objetivo,
  arquivado: r.arquivado, arquivamentoVersao: r.arquivamentoVersao,
  createdAt: r.createdAt, updatedAt: r.updatedAt, deletedAt: r.deletedAt,
});
