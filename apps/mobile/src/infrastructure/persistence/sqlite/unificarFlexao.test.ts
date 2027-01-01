/// <reference types="vite/client" />
import type { TreinoExercicioSyncRow } from '@academia/contracts';
import { expect, it } from 'vitest';

import { exercicioLocalDoPrescrito } from '../../../application/prescricoes/IniciarSessaoPrescritaUseCase';
import { idAtualDoExercicio } from '../../../domain/exercises/exercicioUnificado';
import { createTestDatabase, createTestDatabaseAtVersion } from '../../../test/db-setup';
import { ExerciseSeedLoader, type SeedFile } from '../../exercises/ExerciseSeedLoader';
import { SQLiteExerciseRepository } from '../../exercises/SQLiteExerciseRepository';
import { SQLiteTreinoExercicioRepository } from '../../treinos/SQLiteTreinoExercicioRepository';

import { migrations, MIGRATIONS_SEM_FK, splitSqlStatements } from './migrations';
import { SQLiteDadosPorConta } from './SQLiteDadosPorConta';
import type { SQLiteDatabaseClient } from './SQLiteDatabaseClient';

/**
 * seed-ex-007 e seed-ex-045 são a mesma flexão de braço. A migração passa para o 045 tudo o que
 * o usuário tem no 007. Banco real em memória, parado na versão anterior e com dados dentro.
 */

const ANTES = 36;
const T = '2026-12-01T10:00:00.000Z';
const modulos = import.meta.glob('../../exercises/seeds/*.json', { eager: true }) as Record<string, { default: SeedFile }>;
const seeds = Object.values(modulos).map((m) => m.default).filter((f) => Array.isArray(f.exercises));

async function atualizar(db: SQLiteDatabaseClient, de = ANTES): Promise<void> {
  for (let i = de; i < migrations.length; i += 1) {
    if (MIGRATIONS_SEM_FK.has(i + 1)) await db.exec('PRAGMA foreign_keys = OFF');
    await db.withTransaction(async () => {
      for (const comando of splitSqlStatements(migrations[i])) {
        await db.exec(comando).catch((e: Error) => { if (!/duplicate column/i.test(e.message)) throw e; });
      }
    });
    await db.exec('PRAGMA foreign_keys = ON');
  }
  expect(await db.getAll('PRAGMA foreign_key_check')).toEqual([]);
}
const carregar = (db: SQLiteDatabaseClient) =>
  db.withTransaction(() => new ExerciseSeedLoader(new SQLiteExerciseRepository(db)).loadSeedFiles(seeds));
const exercicio = (db: SQLiteDatabaseClient, id: string) => db.getFirst<{
  name: string; media_local: string | null; media_online: string | null; deleted_at: string | null; dirty: number;
}>('SELECT name, media_local, media_online, deleted_at, dirty FROM exercises WHERE id = ?', [id]);
/** O 045 que o servidor mandou a um aparelho que já tinha o 007. */
const criar045 = (db: SQLiteDatabaseClient, nome = 'Flexao de Braco (catálogo)', excluidoEm: string | null = null, midia: string | null = null) => db.run(
  `INSERT INTO exercises (id, name, normalized_name, group_muscle, category, load_unit, is_custom, created_at, updated_at, deleted_at, media_local, dirty)
   VALUES ('seed-ex-045', ?, ?, 'Peito', 'Composto', 'kg', 0, ?, ?, ?, ?, 0)`,
  [nome, nome.toLowerCase().replace('á', 'a'), T, T, excluidoEm, midia],
);
const treino = (db: SQLiteDatabaseClient, id: string) =>
  db.run('INSERT INTO treinos (id, name, created_at, updated_at, dirty) VALUES (?, ?, ?, ?, 0)', [id, id, T, T]);
const item = (db: SQLiteDatabaseClient, id: string, treinoId: string, exercicioId: string, extra: { carga?: number; excluidoEm?: string } = {}) => db.run(
  `INSERT INTO treino_exercicios (id, treino_id, exercicio_id, ordem, carga_padrao, updated_at, deleted_at, dirty) VALUES (?, ?, ?, 1, ?, ?, ?, 0)`,
  [id, treinoId, exercicioId, extra.carga ?? null, T, extra.excluidoEm ?? null],
);
const itens = (db: SQLiteDatabaseClient, treinoId: string) => db.getAll<{ id: string; exercicio_id: string; carga_padrao: number | null; excluido: number; dirty: number }>(
  `SELECT id, exercicio_id, carga_padrao, deleted_at IS NOT NULL AS excluido, dirty FROM treino_exercicios WHERE treino_id = ? ORDER BY id`, [treinoId]);
async function historico(db: SQLiteDatabaseClient): Promise<void> {
  await db.run(`INSERT INTO sessao_treinos (id, treino_id, treino_nome_snapshot, data_hora_inicio, status, updated_at, dirty) VALUES ('st', 'tr', 'Peito', ?, 'finalizada', ?, 0)`, [T, T]);
  await db.run(
    `INSERT INTO sessao_exercicios (id, sessao_treino_id, exercicio_id, substituido_por_exercicio_id, ordem, nome_snapshot, grupo_muscular_snapshot, categoria_snapshot, updated_at, dirty)
     VALUES ('se-1', 'st', 'seed-ex-007', NULL, 1, 'Flexao de Braco', 'Peito', 'Composto', ?, 0),
            ('se-2', 'st', 'seed-ex-001', 'seed-ex-007', 2, 'Supino', 'Peito', 'Composto', ?, 1)`, [T, T]);
  await db.run(`INSERT INTO series_registradas (id, sessao_exercicio_id, ordem, repeticoes, updated_at, dirty) VALUES ('sr', 'se-1', 1, 20, ?, 0)`, [T]);
}
const sessoes = (db: SQLiteDatabaseClient) => db.getAll(
  'SELECT id, exercicio_id, substituido_por_exercicio_id AS por, nome_snapshot, updated_at, dirty FROM sessao_exercicios ORDER BY id');
const SESSOES_REPASSADAS = [
  { id: 'se-1', exercicio_id: 'seed-ex-045', por: null, nome_snapshot: 'Flexao de Braco', updated_at: T, dirty: 0 },
  { id: 'se-2', exercicio_id: 'seed-ex-001', por: 'seed-ex-045', nome_snapshot: 'Supino', updated_at: T, dirty: 1 },
];

it('instalação nova: só o 045 aparece, com o GIF, antes e depois de carregar o catálogo', async () => {
  const db = createTestDatabase();
  for (const passo of [async () => undefined, () => carregar(db), () => carregar(db)]) {
    await passo();
    expect(await exercicio(db, 'seed-ex-045')).toMatchObject({ name: 'Flexao de Braco', media_local: 'PEITORAL (1)/push-up-bars.gif', deleted_at: null });
    const visiveis = (await new SQLiteExerciseRepository(db).list()).map((e) => e.toPrimitives()).filter((e) => e.normalizedName.startsWith('flexao de braco'));
    expect(visiveis.map((e) => e.id)).not.toContain('seed-ex-007');
  }
});

it.each([
  ['só o 007 existe', async () => undefined],
  ['o 045 tem "(catálogo)"', (db: SQLiteDatabaseClient) => criar045(db)],
  ['o 045 tem o sufixo antigo', (db: SQLiteDatabaseClient) => criar045(db, 'Flexao de Braco (-045)')],
  ['o usuário excluiu o 045 repetido', (db: SQLiteDatabaseClient) => criar045(db, 'Flexao de Braco (catálogo)', T)],
])('%s: treino, histórico, substituição e mídia passam para o 045, e repetir não muda nada', async (_caso, preparar) => {
  const db = createTestDatabaseAtVersion(ANTES);
  await preparar(db);
  await treino(db, 'tr');
  await item(db, 'te', 'tr', 'seed-ex-007', { carga: 12 });
  await historico(db);

  for (let vez = 0; vez < 2; vez += 1) {
    await atualizar(db);
    expect(await exercicio(db, 'seed-ex-045')).toMatchObject({ name: 'Flexao de Braco', media_local: 'PEITORAL (1)/push-up-bars.gif', deleted_at: null });
    expect((await exercicio(db, 'seed-ex-007'))?.deleted_at).not.toBeNull();
    expect(await itens(db, 'tr')).toEqual([{ id: 'te', exercicio_id: 'seed-ex-045', carga_padrao: 12, excluido: 0, dirty: 0 }]);
    expect(await sessoes(db)).toEqual(SESSOES_REPASSADAS);
    expect(await db.getFirst(`SELECT repeticoes FROM series_registradas WHERE sessao_exercicio_id = 'se-1'`)).toEqual({ repeticoes: 20 });
  }
  await carregar(db);
  expect((await exercicio(db, 'seed-ex-045'))?.name).toBe('Flexao de Braco');
});

it('mídia do usuário: a do 007 vai para o 045 que não tem; a que o 045 já tem fica', async () => {
  for (const [do045, esperada] of [[null, 'file://meu-007.gif'], ['file://meu-045.gif', 'file://meu-045.gif']]) {
    const db = createTestDatabaseAtVersion(ANTES);
    await db.run(`UPDATE exercises SET media_local = 'file://meu-007.gif', media_online = 'https://m' WHERE id = 'seed-ex-007'`);
    await criar045(db, undefined, null, do045);
    await atualizar(db);
    expect(await exercicio(db, 'seed-ex-045')).toMatchObject({ media_local: esperada, media_online: 'https://m' });
  }
});

it('007 excluído pelo usuário: sem o 045, continua excluído mesmo depois da carga; com o 045 em uso, ele fica', async () => {
  const sem045 = createTestDatabaseAtVersion(ANTES);
  await new SQLiteExerciseRepository(sem045).delete('seed-ex-007');
  await atualizar(sem045);
  await carregar(sem045);
  expect((await exercicio(sem045, 'seed-ex-045'))?.deleted_at).not.toBeNull();

  const com045 = createTestDatabaseAtVersion(ANTES);
  await criar045(com045);
  await new SQLiteExerciseRepository(com045).delete('seed-ex-007');
  await atualizar(com045);
  expect(await exercicio(com045, 'seed-ex-045')).toMatchObject({ name: 'Flexao de Braco', deleted_at: null });

  const nenhum = createTestDatabaseAtVersion(ANTES);
  await criar045(nenhum, undefined, T);
  await new SQLiteExerciseRepository(nenhum).delete('seed-ex-007');
  await atualizar(nenhum);
  expect((await exercicio(nenhum, 'seed-ex-045'))?.deleted_at).not.toBeNull();
});

it('personalizado do usuário com o nome do catálogo continua existindo, renomeado pela carga com "(2)"', async () => {
  const db = createTestDatabaseAtVersion(ANTES);
  await db.run(`UPDATE exercises SET name = 'Minha Flexao', normalized_name = 'minha flexao' WHERE id = 'seed-ex-007'`);
  await criar045(db);
  await db.run(
    `INSERT INTO exercises (id, name, normalized_name, group_muscle, category, load_unit, is_custom, created_at, updated_at, dirty)
     VALUES ('meu', 'Flexao de Braco', 'flexao de braco', 'Peito', 'Composto', 'kg', 1, ?, ?, 0)`, [T, T]);
  await atualizar(db);
  await carregar(db);
  expect(await exercicio(db, 'meu')).toMatchObject({ name: 'Flexao de Braco (2)', dirty: 1, deleted_at: null });
  expect((await exercicio(db, 'seed-ex-045'))?.name).toBe('Flexao de Braco');
});

it('treino com os dois: fica um, e o outro sobe como excluído; item já excluído nunca vence o que está em uso', async () => {
  const db = createTestDatabaseAtVersion(ANTES);
  await criar045(db);
  for (const id of ['a', 'b', 'c', 'd']) await treino(db, id);
  await item(db, 'a1', 'a', 'seed-ex-007', { carga: 1 });
  await item(db, 'a2', 'a', 'seed-ex-045', { carga: 2 });
  await item(db, 'b1', 'b', 'seed-ex-045', { carga: 1 });
  await item(db, 'b2', 'b', 'seed-ex-007', { carga: 2 });
  await item(db, 'c1', 'c', 'seed-ex-045', { excluidoEm: T });
  await item(db, 'c2', 'c', 'seed-ex-007', { carga: 3 });
  await item(db, 'd1', 'd', 'seed-ex-007', { excluidoEm: T });
  await item(db, 'd2', 'd', 'seed-ex-045', { carga: 4 });

  await atualizar(db);

  const vivo = (id: string, carga: number) => ({ id, exercicio_id: 'seed-ex-045', carga_padrao: carga, excluido: 0, dirty: 0 });
  const fora = (id: string, carga: number | null, dirty: number) => ({ id, exercicio_id: 'seed-ex-007', carga_padrao: carga, excluido: 1, dirty });
  expect(await itens(db, 'a')).toEqual([vivo('a1', 1), fora('a2', 2, 1)]);
  expect(await itens(db, 'b')).toEqual([vivo('b1', 1), fora('b2', 2, 1)]);
  expect(await itens(db, 'c')).toEqual([fora('c1', null, 0), vivo('c2', 3)]);
  expect(await itens(db, 'd')).toEqual([fora('d1', null, 0), vivo('d2', 4)]);
});

interface Config { grupo?: string; series?: number; reps?: number; carga?: number; em?: string }
const configurado = (db: SQLiteDatabaseClient, id: string, treinoId: string, exercicioId: string, c: Config = {}) => db.run(
  `INSERT INTO treino_exercicios (id, treino_id, exercicio_id, ordem, grupo_id, series_recomendadas, execucoes_recomendadas, carga_padrao, updated_at, dirty)
   VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, 0)`,
  [id, treinoId, exercicioId, c.grupo ?? null, c.series ?? null, c.reps ?? null, c.carga ?? null, c.em ?? T],
);
const MAIS_NOVO = '2026-12-20T10:00:00.000Z';

it.each<[string, Config, Config, string]>([
  ['o que está em grupo vence o avulso, mesmo mais preenchido', { series: 3, reps: 12, carga: 20 }, { grupo: 'g' }, 'b'],
  ['o de prescrição preenchida vence o vazio, mesmo mais antigo', { em: MAIS_NOVO }, { series: 3, reps: 12, carga: 20 }, 'b'],
  ['no empate, o de menor ID, mesmo que o outro tenha sido alterado depois', { series: 3 }, { series: 4, em: MAIS_NOVO }, 'a'],
])('treino com os dois: %s', async (_caso, do007, do045, vencedor) => {
  const db = createTestDatabaseAtVersion(ANTES);
  await criar045(db);
  await treino(db, 'tr');
  await configurado(db, 'a', 'tr', 'seed-ex-007', do007);
  await configurado(db, 'b', 'tr', 'seed-ex-045', do045);
  await configurado(db, 'c', 'tr', 'seed-ex-001', { grupo: 'g' });
  await configurado(db, 'd', 'tr', 'seed-ex-002', { grupo: 'g' });

  await atualizar(db);

  expect(await db.getAll(`SELECT id FROM treino_exercicios WHERE treino_id = 'tr' AND exercicio_id = 'seed-ex-045' AND deleted_at IS NULL`)).toEqual([{ id: vencedor }]);
});

it.each([['o que editou', [0, 1]], ['o desatualizado', [1, 0]]])('dois aparelhos, um sem a última edição do outro, mantêm o mesmo item (sobe primeiro %s)', async (_caso, ordem) => {
  const aparelhos = await Promise.all([{ carga: 20, em: MAIS_NOVO }, { carga: 10 }].map(async (b) => {
    const db = createTestDatabaseAtVersion(ANTES);
    await criar045(db);
    await treino(db, 'tr');
    await configurado(db, 'a', 'tr', 'seed-ex-007', { carga: 10 });
    await configurado(db, 'b', 'tr', 'seed-ex-045', b);
    return db;
  }));
  // O servidor tem a edição, aceita a linha mais nova e nunca troca o exercício de uma que já existe.
  await aparelhos[0].run('UPDATE treino_exercicios SET dirty = 1');
  const servidor = new Map((await new SQLiteTreinoExercicioRepository(aparelhos[0]).getDirty()).map((i) => [i.id, i]));
  await aparelhos[0].run('UPDATE treino_exercicios SET dirty = 0');
  const momento = (i: TreinoExercicioSyncRow) => [i.updatedAt, i.deletedAt ?? ''].sort()[1];
  const sincronizar = async (db: SQLiteDatabaseClient) => {
    const repositorio = new SQLiteTreinoExercicioRepository(db);
    for (const i of await repositorio.getDirty()) {
      const guardado = servidor.get(i.id)!;
      if (momento(i) >= momento(guardado)) servidor.set(i.id, { ...i, exercicioId: guardado.exercicioId });
    }
    await repositorio.applyServerRows([...servidor.values()].map((i) => ({ ...i, exercicioId: idAtualDoExercicio(i.exercicioId) })));
  };

  for (const db of aparelhos) await atualizar(db);
  for (const n of [...ordem, ...ordem]) await sincronizar(aparelhos[n]);

  for (const db of aparelhos) {
    expect((await itens(db, 'tr')).map(({ id, exercicio_id, excluido, dirty }) => ({ id, exercicio_id, excluido, dirty }))).toEqual([
      { id: 'a', exercicio_id: 'seed-ex-045', excluido: 0, dirty: 0 }, { id: 'b', exercicio_id: 'seed-ex-007', excluido: 1, dirty: 0 },
    ]);
  }
  expect([...servidor.values()].filter((i) => i.deletedAt === null).map((i) => i.id)).toEqual(['a']);
});

it('grupo que fica com um exercício só é desfeito e sobe; o bi-set que continua inteiro não muda', async () => {
  const db = createTestDatabaseAtVersion(ANTES);
  await criar045(db);
  for (const id of ['avulso', 'dois-grupos', 'mesmo', 'sem-007']) await treino(db, id);
  // 007 avulso e bi-set 045 + supino: fica o bi-set.
  await configurado(db, 'a1', 'avulso', 'seed-ex-007');
  await configurado(db, 'a2', 'avulso', 'seed-ex-045', { grupo: 'g1' });
  await configurado(db, 'a3', 'avulso', 'seed-ex-001', { grupo: 'g1' });
  // Um bi-set com cada: o do item que sai fica com um só.
  await configurado(db, 'b1', 'dois-grupos', 'seed-ex-007', { grupo: 'g2' });
  await configurado(db, 'b2', 'dois-grupos', 'seed-ex-001', { grupo: 'g2' });
  await configurado(db, 'b3', 'dois-grupos', 'seed-ex-045', { grupo: 'g3' });
  await configurado(db, 'b4', 'dois-grupos', 'seed-ex-002', { grupo: 'g3' });
  // Os dois no mesmo bi-set.
  await configurado(db, 'c1', 'mesmo', 'seed-ex-007', { grupo: 'g4' });
  await configurado(db, 'c2', 'mesmo', 'seed-ex-045', { grupo: 'g4' });
  await configurado(db, 'd1', 'sem-007', 'seed-ex-001', { grupo: 'g5' });

  await atualizar(db);

  const vivos = await db.getAll<{ id: string; grupo_id: string | null; dirty: number; mudou: number }>(
    `SELECT id, grupo_id, dirty, updated_at > ? AS mudou FROM treino_exercicios WHERE deleted_at IS NULL ORDER BY id`, [T]);
  const igual = (id: string, grupo: string) => ({ id, grupo_id: grupo, dirty: 0, mudou: 0 });
  const desfeito = (id: string) => ({ id, grupo_id: null, dirty: 1, mudou: 1 });
  expect(vivos).toEqual([igual('a2', 'g1'), igual('a3', 'g1'), igual('b1', 'g2'), igual('b2', 'g2'), desfeito('b4'), desfeito('c1'), igual('d1', 'g5')]);
});

it('sessão com os dois exercícios: as duas linhas e todas as séries ficam', async () => {
  const db = createTestDatabaseAtVersion(ANTES);
  await criar045(db);
  await historico(db);
  await db.run(`UPDATE sessao_exercicios SET exercicio_id = 'seed-ex-045', substituido_por_exercicio_id = NULL WHERE id = 'se-2'`);
  await db.run(`INSERT INTO series_registradas (id, sessao_exercicio_id, ordem, repeticoes, updated_at, dirty) VALUES ('sr-2', 'se-2', 1, 15, ?, 0), ('sr-3', 'se-2', 2, 12, ?, 0)`, [T, T]);

  await atualizar(db);

  expect(await db.getAll(
    `SELECT se.id, se.exercicio_id, sr.repeticoes FROM sessao_exercicios se JOIN series_registradas sr ON sr.sessao_exercicio_id = se.id ORDER BY sr.id`,
  )).toEqual([['se-1', 20], ['se-2', 15], ['se-2', 12]].map(([id, repeticoes]) => ({ id, exercicio_id: 'seed-ex-045', repeticoes })));
});

it('045 provisório recebe os dados do 007, e a mídia que o usuário pôs nele fica', async () => {
  const db = createTestDatabaseAtVersion(ANTES);
  await new SQLiteExerciseRepository(db).criarProvisoriosSeFaltarem(['seed-ex-045']);
  await db.run(`UPDATE exercises SET media_local = 'file://minha.gif' WHERE id = 'seed-ex-045'`);

  await atualizar(db);

  expect(await db.getFirst(
    `SELECT name, group_muscle, equipment, media_local, catalog_version, deleted_at FROM exercises WHERE id = 'seed-ex-045'`,
  )).toEqual({ name: 'Flexao de Braco', group_muscle: 'Peito, Triceps, Ombros', equipment: 'Peso corporal', media_local: 'file://minha.gif', catalog_version: 0, deleted_at: null });
});

it('alternativas: passam para o 045 sem repetir par nem apontar para si; entre duas vale a mais recente', async () => {
  const db = createTestDatabaseAtVersion(ANTES);
  await criar045(db);
  const novo = '2026-12-20T10:00:00.000Z';
  const par = (a: string, b: string, quando: string, excluido: string | null, dirty: number) => db.run(
    'INSERT INTO exercise_alternatives (exercicio_id, alternativa_id, updated_at, deleted_at, dirty) VALUES (?, ?, ?, ?, ?)', [a, b, quando, excluido, dirty]);
  await par('seed-ex-007', 'seed-ex-001', T, null, 0);
  await par('seed-ex-002', 'seed-ex-007', T, null, 1);
  await par('seed-ex-007', 'seed-ex-045', T, null, 0);
  await par('seed-ex-007', 'seed-ex-004', novo, novo, 1);
  await par('seed-ex-045', 'seed-ex-004', T, null, 0);
  await par('seed-ex-007', 'seed-ex-005', T, null, 0);
  await par('seed-ex-045', 'seed-ex-005', novo, novo, 0);
  for (const tabela of ['exercise_equivalent_alternatives', 'exercise_muscle_group_alternatives']) {
    await db.run(`INSERT INTO ${tabela} VALUES ('seed-ex-007', 'seed-ex-001'), ('seed-ex-045', 'seed-ex-001'), ('seed-ex-002', 'seed-ex-007'), ('seed-ex-045', 'seed-ex-007')`);
  }

  await atualizar(db);

  expect(await db.getAll('SELECT exercicio_id AS a, alternativa_id AS b, deleted_at AS fim, dirty FROM exercise_alternatives ORDER BY a, b')).toEqual([
    { a: 'seed-ex-002', b: 'seed-ex-045', fim: null, dirty: 1 },
    { a: 'seed-ex-045', b: 'seed-ex-001', fim: null, dirty: 0 },
    { a: 'seed-ex-045', b: 'seed-ex-004', fim: novo, dirty: 1 },
    { a: 'seed-ex-045', b: 'seed-ex-005', fim: novo, dirty: 0 },
  ]);
  for (const tabela of ['exercise_equivalent_alternatives', 'exercise_muscle_group_alternatives']) {
    expect(await db.getAll(`SELECT * FROM ${tabela} ORDER BY 1, 2`)).toEqual([
      { exercicio_id: 'seed-ex-002', alternativa_id: 'seed-ex-045' }, { exercicio_id: 'seed-ex-045', alternativa_id: 'seed-ex-001' },
    ]);
  }
});

it('backup antigo (.db de uma versão bem anterior): ao abrir, o histórico e o treino apontam para o 045', async () => {
  const db = createTestDatabaseAtVersion(24);
  await treino(db, 'tr');
  await item(db, 'te', 'tr', 'seed-ex-007', { carga: 12 });
  await historico(db);

  await atualizar(db, 24);

  expect(await itens(db, 'tr')).toMatchObject([{ id: 'te', exercicio_id: 'seed-ex-045', carga_padrao: 12 }]);
  expect(await sessoes(db)).toEqual(SESSOES_REPASSADAS);
});

it('histórico guardado de outra conta do aparelho volta apontando para o 045', async () => {
  const db = createTestDatabaseAtVersion(ANTES);
  const ajustes = new Map([['dados.dono', 'ana']]);
  const contas = new SQLiteDadosPorConta(db, { getItem: async (k) => ajustes.get(k) ?? null, setItem: async (k, v) => { ajustes.set(k, v); } });
  await historico(db);
  await contas.acertar('bia');
  await atualizar(db);
  ajustes.set('dados.dono', 'bia');

  await contas.acertar('ana');

  expect(await sessoes(db)).toEqual(SESSOES_REPASSADAS);
});

it('nenhuma coluna de exercício do banco fica fora: o 007 só sobra na própria linha e no item repetido', async () => {
  const db = createTestDatabaseAtVersion(ANTES);
  await criar045(db);
  await treino(db, 'tr');
  await item(db, 'a', 'tr', 'seed-ex-007');
  await item(db, 'b', 'tr', 'seed-ex-045');
  await historico(db);
  for (const tabela of ['exercise_alternatives', 'exercise_equivalent_alternatives', 'exercise_muscle_group_alternatives']) {
    await db.run(`INSERT INTO ${tabela} (exercicio_id, alternativa_id) VALUES ('seed-ex-007', 'seed-ex-001'), ('seed-ex-002', 'seed-ex-007')`);
  }
  await atualizar(db);
  const colunas = await db.getAll<{ t: string; c: string }>(
    `SELECT m.name AS t, p.name AS c FROM sqlite_master m JOIN pragma_table_info(m.name) p
     WHERE m.type = 'table' AND (p.name LIKE '%exercicio_id' OR p.name LIKE '%exercise_id' OR p.name = 'alternativa_id') AND p.name <> 'sessao_exercicio_id' ORDER BY 1, 2`);
  expect(colunas.map(({ t, c }) => `${t}.${c}`)).toEqual([
    'exercise_alternatives.alternativa_id', 'exercise_alternatives.exercicio_id',
    'exercise_equivalent_alternatives.alternativa_id', 'exercise_equivalent_alternatives.exercicio_id',
    'exercise_muscle_group_alternatives.alternativa_id', 'exercise_muscle_group_alternatives.exercicio_id',
    'sessao_exercicios.exercicio_id', 'sessao_exercicios.substituido_por_exercicio_id',
    'treino_exercicios.exercicio_id',
  ]);

  // Qualquer coluna de qualquer tabela, e não só as de exercício: um ID dentro de um JSON também apareceria.
  const todas = await db.getAll<{ t: string; c: string }>(
    `SELECT m.name AS t, p.name AS c FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type = 'table'`);
  const comExclusao = new Set(todas.filter(({ c }) => c === 'deleted_at').map(({ t }) => t));
  for (const { t, c } of todas) {
    const ativas = comExclusao.has(t) ? 'AND deleted_at IS NULL' : '';
    expect([t, c, await db.getFirst(`SELECT COUNT(*) AS n FROM "${t}" WHERE "${c}" LIKE '%seed-ex-007%' ${ativas}`)]).toEqual([t, c, { n: 0 }]);
  }
  expect(await db.getAll(`SELECT id, dirty FROM treino_exercicios WHERE exercicio_id = 'seed-ex-007'`)).toEqual([{ id: 'b', dirty: 1 }]);
});

it('ficha do personal guardada no aparelho que cite o 007 usa o 045', async () => {
  const local = await exercicioLocalDoPrescrito(new SQLiteExerciseRepository(createTestDatabase()), 'aluno', { id: 'seed-ex-007', nome: 'Flexao de Braco', tipo: 'reps_load' });
  expect(local?.toPrimitives().id).toBe('seed-ex-045');
});
