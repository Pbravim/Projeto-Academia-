import type { PlanoBlocoSyncRow, PlanoSyncRow } from '@academia/contracts';
import { beforeEach, describe, expect, it } from 'vitest';

import { createTestDatabase, createTestDatabaseAtVersion } from '../../test/db-setup';
import { migrations, splitSqlStatements } from '../persistence/sqlite/migrations';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { SQLitePlanoRepository } from './SQLitePlanoRepository';
import { SQLitePlanoSemanalRepository } from './SQLitePlanoSemanalRepository';
import { SQLitePlanoSyncRepository } from './SQLitePlanoSyncRepository';

// Posição fixa da migração que marca o plano para subir; outras vêm depois dela.
const MIGRACAO_PLANO_SYNC = migrations.findIndex((sql) => sql.includes('UPDATE plano_blocos SET'));

const EPOCA = '1970-01-01T00:00:00.000Z';
const T1 = '2026-12-29T10:00:00.000Z';
const T2 = '2026-12-29T11:00:00.000Z';
const T3 = '2026-12-29T12:00:00.000Z';
// Depois de qualquer "agora" em que o teste rode: a migração compara com a criação do plano.
const FUTURO = '2099-01-01T00:00:00.000Z';
const VAZIA = { seg: null, ter: null, qua: null, qui: null, sex: null, sab: null, dom: null };

let db: SQLiteDatabaseClient;
let sync: SQLitePlanoSyncRepository;
let planoRepo: SQLitePlanoRepository;
let semanal: SQLitePlanoSemanalRepository;

async function criarTreino(conn: SQLiteDatabaseClient, id: string) {
  await conn.run('INSERT INTO treinos (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)', [id, id, T1, T1]);
}
const estado = (tabela: string, id: string) =>
  db.getFirst<{ dirty: number; updated_at: string; deleted_at: string | null; nome: string }>(
    `SELECT dirty, updated_at, deleted_at, nome FROM ${tabela} WHERE id = ?`, [id]);
const planoDoServidor = (over: Partial<PlanoSyncRow> = {}): PlanoSyncRow => ({
  id: 'plano-padrao', nome: 'Plano da conta', dataInicio: '2026-12-28', ativo: true, createdAt: T1, updatedAt: T2, deletedAt: null, ...over,
});
const blocoDoServidor = (over: Partial<PlanoBlocoSyncRow> = {}): PlanoBlocoSyncRow => ({
  id: 'bloco-padrao', planoId: 'plano-padrao', ordem: 1, nome: 'Acumulação', objetivo: 'hipertrofia', semanas: 4,
  regra: 'dupla', regraParams: null, semana: { ...VAZIA, seg: 'tr-a' }, updatedAt: T2, deletedAt: null, ...over,
});

beforeEach(async () => {
  db = createTestDatabase();
  sync = new SQLitePlanoSyncRepository(db);
  planoRepo = new SQLitePlanoRepository(db, () => T1);
  semanal = new SQLitePlanoSemanalRepository(db, () => null, () => T1);
  await criarTreino(db, 'tr-a');
  await criarTreino(db, 'tr-b');
});

describe('migração: estado de sync do plano padrão', () => {
  it('aparelho novo, sem semana montada: o plano padrão vale como o mais antigo e não sobe', async () => {
    expect(await estado('planos', 'plano-padrao')).toMatchObject({ dirty: 0, updated_at: EPOCA });
    expect(await estado('plano_blocos', 'bloco-padrao')).toMatchObject({ dirty: 0, updated_at: EPOCA });
    await expect(sync.getDirty()).resolves.toEqual({ planos: [], planoBlocos: [] });
  });

  it('aparelho que já tinha a semana montada: ela sobe, mas sem vencer o que a conta já guarda', async () => {
    const antes = createTestDatabaseAtVersion(MIGRACAO_PLANO_SYNC);
    await criarTreino(antes, 'tr-a');
    await antes.run("UPDATE plano_semanal SET treino_id = 'tr-a' WHERE dia_semana = 'qua'");
    for (const sql of splitSqlStatements(migrations[MIGRACAO_PLANO_SYNC])) await antes.run(sql);

    const enviado = await new SQLitePlanoSyncRepository(antes).getDirty();
    expect(enviado.planos).toEqual([expect.objectContaining({ id: 'plano-padrao', updatedAt: EPOCA })]);
    expect(enviado.planoBlocos).toEqual([
      expect.objectContaining({ id: 'bloco-padrao', updatedAt: EPOCA, semana: { ...VAZIA, qua: 'tr-a' } }),
    ]);
  });

  it('plano já editado antes da migração mantém a própria data', async () => {
    const antes = createTestDatabaseAtVersion(MIGRACAO_PLANO_SYNC);
    await antes.run("UPDATE planos SET nome = 'Ciclo', data_inicio = '2026-12-28', updated_at = ? WHERE id = 'plano-padrao'", [FUTURO]);
    await antes.run("UPDATE plano_blocos SET nome = 'Base', updated_at = ? WHERE id = 'bloco-padrao'", [FUTURO]);
    for (const sql of splitSqlStatements(migrations[MIGRACAO_PLANO_SYNC])) await antes.run(sql);
    await expect(antes.getFirst('SELECT updated_at, dirty FROM planos')).resolves.toEqual({ updated_at: FUTURO, dirty: 1 });
    await expect(antes.getFirst('SELECT updated_at, dirty FROM plano_blocos')).resolves.toEqual({ updated_at: FUTURO, dirty: 1 });
  });
});

describe('o que sobe para a conta', () => {
  it('mexer na semana em uso marca o bloco aplicado, e o plano vai junto', async () => {
    await semanal.setDia('seg', 'tr-a');
    const { planos, planoBlocos } = await sync.getDirty();
    expect(planos.map((p) => p.id)).toEqual(['plano-padrao']);
    expect(planoBlocos).toEqual([{
      id: 'bloco-padrao', planoId: 'plano-padrao', ordem: 1, nome: 'Bloco 1', objetivo: 'livre', semanas: null,
      regra: 'livre', regraParams: null, semana: { ...VAZIA, seg: 'tr-a' }, updatedAt: T1, deletedAt: null,
    }]);
  });

  it('bloco que não está em uso sobe com a semana modelo dele', async () => {
    const salvo = await planoRepo.salvarEstrutura({
      nome: 'Ciclo', dataInicio: '2026-12-28',
      blocos: [
        { id: 'bloco-padrao', nome: 'Base', objetivo: 'hipertrofia', semanas: 4, regra: 'dupla' },
        { id: null, nome: 'Deload', objetivo: 'deload', semanas: 1, regra: 'deload' },
      ],
    });
    const deload = salvo.blocos[1].id;
    await planoRepo.setDiaDoBloco(deload, 'sex', 'tr-b');

    const { planos, planoBlocos } = await sync.getDirty();
    expect(planos).toEqual([expect.objectContaining({ nome: 'Ciclo', dataInicio: '2026-12-28', ativo: true })]);
    expect(planoBlocos.find((b) => b.id === deload)).toMatchObject({ semanas: 1, regra: 'deload', semana: { ...VAZIA, sex: 'tr-b' } });
  });

  it('bloco removido sobe como excluído', async () => {
    await planoRepo.salvarEstrutura({
      nome: 'Ciclo', dataInicio: null,
      blocos: [{ id: null, nome: 'Novo', objetivo: 'livre', semanas: null, regra: 'livre' }],
    });
    const { planoBlocos } = await sync.getDirty();
    expect(planoBlocos.find((b) => b.id === 'bloco-padrao')?.deletedAt).toBe(T1);
  });

  it('apagar um treino marca os blocos que o usavam', async () => {
    await db.run("INSERT INTO plano_blocos (id, plano_id, ordem, nome, updated_at, dirty) VALUES ('b2', 'plano-padrao', 2, 'B2', ?, 0)", [EPOCA]);
    await db.run("INSERT INTO plano_bloco_dias (bloco_id, dia_semana, treino_id) VALUES ('b2', 'ter', 'tr-b')");
    await db.run("UPDATE plano_semanal SET treino_id = 'tr-b' WHERE dia_semana = 'seg'");
    await semanal.clearTreino('tr-b');
    const { planoBlocos } = await sync.getDirty();
    expect(planoBlocos.map((b) => [b.id, b.semana.seg, b.semana.ter])).toEqual([['bloco-padrao', null, null], ['b2', null, null]]);
  });

  it('repositório sem relógio de sync (banco anterior aos blocos) não marca nada', async () => {
    await new SQLitePlanoSemanalRepository(db).setDia('seg', 'tr-a');
    await expect(sync.getDirty()).resolves.toEqual({ planos: [], planoBlocos: [] });
  });
});

describe('o que chega da conta', () => {
  it('aparelho novo recebe o plano e a semana do bloco em uso vai para a semana do aparelho', async () => {
    await sync.applyServerRows([planoDoServidor()], [blocoDoServidor()]);
    await expect(planoRepo.getAtivo()).resolves.toMatchObject({
      nome: 'Plano da conta', dataInicio: '2026-12-28', blocoAplicadoId: 'bloco-padrao',
      blocos: [{ id: 'bloco-padrao', nome: 'Acumulação', objetivo: 'hipertrofia', semanas: 4, regra: 'dupla' }],
    });
    await expect(semanal.getPlano()).resolves.toEqual({ ...VAZIA, seg: 'tr-a' });
    await expect(sync.getDirty()).resolves.toEqual({ planos: [], planoBlocos: [] });
  });

  it('bloco que não está em uso guarda a semana modelo, sem mexer na semana do aparelho', async () => {
    await sync.applyServerRows([planoDoServidor()], [
      blocoDoServidor(),
      blocoDoServidor({ id: 'deload', ordem: 2, nome: 'Deload', semanas: 1, semana: { ...VAZIA, sex: 'tr-b' } }),
    ]);
    await expect(planoRepo.getSemanaDoBloco('deload')).resolves.toEqual({ ...VAZIA, sex: 'tr-b' });
    await expect(semanal.getPlano()).resolves.toEqual({ ...VAZIA, seg: 'tr-a' });
  });

  it('treino que não existe neste aparelho vira descanso', async () => {
    await db.run("UPDATE treinos SET deleted_at = ? WHERE id = 'tr-b'", [T1]);
    await sync.applyServerRows([planoDoServidor()], [blocoDoServidor({ semana: { ...VAZIA, seg: 'sumiu', ter: 'tr-b', qua: 'tr-a' } })]);
    await expect(semanal.getPlano()).resolves.toEqual({ ...VAZIA, qua: 'tr-a' });
  });

  it('eco do que acabou de subir limpa a pendência', async () => {
    await semanal.setDia('seg', 'tr-a');
    const { planos, planoBlocos } = await sync.getDirty();
    await sync.applyServerRows(planos, planoBlocos);
    await expect(sync.getDirty()).resolves.toEqual({ planos: [], planoBlocos: [] });
    await expect(semanal.getPlano()).resolves.toEqual({ ...VAZIA, seg: 'tr-a' });
  });

  it('edição local mais nova e ainda não enviada não é atropelada, nem a semana dela', async () => {
    await new SQLitePlanoSemanalRepository(db, () => null, () => T3).setDia('qui', 'tr-b');
    await sync.applyServerRows([planoDoServidor()], [blocoDoServidor()]);
    expect(await estado('plano_blocos', 'bloco-padrao')).toMatchObject({ dirty: 1, updated_at: T3, nome: 'Bloco 1' });
    await expect(semanal.getPlano()).resolves.toEqual({ ...VAZIA, qui: 'tr-b' });
  });

  it('exclusão vinda da conta apaga o bloco e não toca na semana', async () => {
    await semanal.setDia('seg', 'tr-a');
    await sync.applyServerRows([], [blocoDoServidor({ deletedAt: T3, updatedAt: T3 })]);
    expect((await estado('plano_blocos', 'bloco-padrao'))?.deleted_at).toBe(T3);
    await expect(semanal.getPlano()).resolves.toEqual({ ...VAZIA, seg: 'tr-a' });
  });

  it('bloco de plano que o aparelho não conhece é ignorado', async () => {
    await sync.applyServerRows([], [blocoDoServidor({ id: 'orfao', planoId: 'outro-plano' })]);
    await expect(db.getFirst("SELECT id FROM plano_blocos WHERE id = 'orfao'")).resolves.toBeNull();
  });
});

describe('troca de conta', () => {
  it('descarta o que estava por subir', async () => {
    await semanal.setDia('seg', 'tr-a');
    await sync.descartarPendencias();
    await expect(sync.getDirty()).resolves.toEqual({ planos: [], planoBlocos: [] });
  });
});
