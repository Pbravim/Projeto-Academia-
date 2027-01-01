import type { SyncRequest } from '@academia/contracts';

import { guardadaVence, type Relogio, skip } from '../lww';
import { travarTabela } from '../trava';

import type { ApplyCtx } from './types';

export async function applySessaoTreinos(
  ctx: ApplyCtx,
  rows: SyncRequest['changes']['sessaoTreinos'],
) {
  const { tx, userId, now, log } = ctx;
  if (rows.length > 0) await travarTabela(ctx, 'sessao_treinos');
  // Fetch only rows owned by this user
  const existing = rows.length === 0 ? [] : await tx.sessaoTreino.findMany({
    where: { id: { in: rows.map((r) => r.id) }, userId },
    select: { id: true, updatedAt: true, deletedAt: true },
  });
  const existingMap = new Map<string, Relogio>(
    existing.map((r: any) => [r.id, r]),
  );

  // Skip incoming ids that belong to a different user
  const allInDb = rows.length === 0 ? [] : await tx.sessaoTreino.findMany({
    where: { id: { in: rows.map((r) => r.id) } },
    select: { id: true },
  });
  const ownedIds = new Set(existing.map((r: any) => r.id));
  const rejected = new Set<string>(
    allInDb.map((r: any) => r.id).filter((id: string) => !ownedIds.has(id)),
  );
  skip(log, 'sessaoTreino', userId, rejected);

  // A ficha de treino pode nunca ter chegado ao servidor (criada sem conta, ou por outra conta no
  // mesmo aparelho). A sessão é guardada assim mesmo, sem a ligação: o nome da ficha fica no
  // snapshot. Sem isto, a chave estrangeira recusaria o backup inteiro, a cada tentativa.
  const fichas = [...new Set(rows.map((r) => r.treinoId).filter((id): id is string => typeof id === 'string'))];
  const conhecidas = new Set<string>(fichas.length === 0 ? [] : (await tx.treino.findMany({
    where: { id: { in: fichas }, userId }, select: { id: true },
  })).map((r: any) => r.id));

  for (const row of rows) {
    if (rejected.has(row.id)) continue;
    if (guardadaVence(row, existingMap.get(row.id))) {
      // Só o carimbo, nunca a cópia lida (ver guardadaVence).
      await tx.sessaoTreino.updateMany({ where: { id: row.id, userId }, data: { serverUpdatedAt: now } });
      continue;
    }
    await tx.sessaoTreino.upsert({
      where: { id: row.id },
      create: {
        id: row.id, treinoId: row.treinoId && conhecidas.has(row.treinoId) ? row.treinoId : null,
        treinoNomeSnapshot: row.treinoNomeSnapshot,
        dataHoraInicio: row.dataHoraInicio, dataHoraFim: row.dataHoraFim,
        status: row.status, arquivado: row.arquivado,
        createdAt: row.createdAt, updatedAt: row.updatedAt,
        deletedAt: row.deletedAt, dirty: false, serverUpdatedAt: now,
        userId,
      },
      update: {
        // A ficha pode ter chegado depois da sessão. Sem ela, a ligação guardada fica como está.
        ...(row.treinoId && conhecidas.has(row.treinoId) ? { treinoId: row.treinoId } : {}),
        treinoNomeSnapshot: row.treinoNomeSnapshot,
        dataHoraFim: row.dataHoraFim, status: row.status,
        arquivado: row.arquivado, updatedAt: row.updatedAt,
        deletedAt: row.deletedAt, dirty: false, serverUpdatedAt: now,
      },
    });
    existingMap.set(row.id, row);
  }
}

export const mapSessaoTreino = (r: any) => ({
  id: r.id, treinoId: r.treinoId, treinoNomeSnapshot: r.treinoNomeSnapshot,
  dataHoraInicio: r.dataHoraInicio, dataHoraFim: r.dataHoraFim,
  status: r.status, arquivado: r.arquivado,
  createdAt: r.createdAt, updatedAt: r.updatedAt, deletedAt: r.deletedAt,
});
