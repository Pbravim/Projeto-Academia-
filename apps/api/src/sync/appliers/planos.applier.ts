import type { PlanoBlocoSyncRow, PlanoSemanaSync, PlanoSyncRow } from '@academia/contracts';
import type { Prisma } from '@prisma/client';

import { guardadaVence, lwwUpdate, type Relogio } from '../lww';
import { travarTabela } from '../trava';

import type { ApplyCtx } from './types';

const DIAS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'] as const;

/** Sempre os sete dias, com `null` em descanso — o que chega faltando vira descanso. */
function semanaCompleta(semana: Partial<PlanoSemanaSync> | null | undefined): PlanoSemanaSync {
  const completa = {} as PlanoSemanaSync;
  for (const dia of DIAS) {
    const treinoId = semana?.[dia];
    completa[dia] = typeof treinoId === 'string' && treinoId.length > 0 ? treinoId : null;
  }
  return completa;
}

// A chave dos planos é (userId, id): não há linha "de outro usuário" a rejeitar,
// cada conta só enxerga e grava as suas.
export async function applyPlanos(ctx: ApplyCtx, rows: PlanoSyncRow[]) {
  const { tx, userId, now } = ctx;
  if (rows.length === 0) return;
  await travarTabela(ctx, 'planos');
  const existing = await tx.plano.findMany({
    where: { userId, id: { in: rows.map((r) => r.id) } },
  });
  const existingMap = new Map<string, any>(existing.map((r: any) => [r.id, r]));

  for (const row of rows) {
    const atual = existingMap.get(row.id);
    const winner = lwwUpdate<PlanoSyncRow>(row, atual ? mapPlano(atual) : undefined);
    const campos = {
      nome: winner.nome, dataInicio: winner.dataInicio ?? null, ativo: winner.ativo,
      updatedAt: winner.updatedAt, deletedAt: winner.deletedAt ?? null, serverUpdatedAt: now,
      // Cliente que não manda o campo (app antigo) não apaga o que está guardado.
      ...(winner.historicoDoInicio ? { historicoDoInicio: winner.historicoDoInicio as unknown as Prisma.InputJsonValue } : {}),
    };
    await tx.plano.upsert({
      where: { userId_id: { userId, id: row.id } },
      create: { userId, id: row.id, createdAt: winner.createdAt, ...campos },
      update: campos,
    });
    existingMap.set(row.id, winner);
  }
}

export async function applyPlanoBlocos(ctx: ApplyCtx, rows: PlanoBlocoSyncRow[]) {
  const { tx, userId, now, log } = ctx;
  if (rows.length === 0) return;
  await travarTabela(ctx, 'plano_blocos');

  // Bloco sem o plano na conta é pulado com log (nunca aborta o sync, ver lww.ts).
  const planos = await tx.plano.findMany({
    where: { userId, id: { in: [...new Set(rows.map((r) => r.planoId))] } },
    select: { id: true },
  });
  const planosDaConta = new Set<string>(planos.map((p: any) => p.id));
  const semPlano = rows.filter((r) => !planosDaConta.has(r.planoId)).map((r) => r.id);
  if (semPlano.length > 0) {
    log.warn(`sync: skipping ${semPlano.length} planoBloco row(s) without plano for user ${userId}: ${semPlano.join(', ')}`);
  }

  const existing = await tx.planoBloco.findMany({
    where: { userId, id: { in: rows.map((r) => r.id) } },
  });
  const existingMap = new Map<string, any>(existing.map((r: any) => [r.id, r]));

  for (const row of rows) {
    if (!planosDaConta.has(row.planoId)) continue;
    const atual = existingMap.get(row.id);
    const winner = lwwUpdate<PlanoBlocoSyncRow>(row, atual ? mapPlanoBloco(atual) : undefined);
    const campos = {
      planoId: winner.planoId, ordem: winner.ordem, nome: winner.nome, objetivo: winner.objetivo,
      semanas: winner.semanas ?? null, regra: winner.regra, regraParams: winner.regraParams ?? null,
      semana: semanaCompleta(winner.semana),
      updatedAt: winner.updatedAt, deletedAt: winner.deletedAt ?? null, serverUpdatedAt: now,
    };
    await tx.planoBloco.upsert({
      where: { userId_id: { userId, id: row.id } },
      create: { userId, id: row.id, ...campos },
      // Só o carimbo quando a guardada vence, nunca a cópia lida (ver guardadaVence).
      update: guardadaVence(row, atual) ? { serverUpdatedAt: now } : campos,
    });
    existingMap.set(row.id, winner);
  }
}

export const mapPlano = (r: any): PlanoSyncRow & Relogio => ({
  id: r.id, nome: r.nome, dataInicio: r.dataInicio ?? null, ativo: r.ativo,
  createdAt: r.createdAt, updatedAt: r.updatedAt, deletedAt: r.deletedAt ?? null,
  ...(r.historicoDoInicio ? { historicoDoInicio: r.historicoDoInicio } : {}),
});

export const mapPlanoBloco = (r: any): PlanoBlocoSyncRow & Relogio => ({
  id: r.id, planoId: r.planoId, ordem: r.ordem, nome: r.nome, objetivo: r.objetivo,
  semanas: r.semanas ?? null, regra: r.regra, regraParams: r.regraParams ?? null,
  semana: semanaCompleta(r.semana),
  updatedAt: r.updatedAt, deletedAt: r.deletedAt ?? null,
});
