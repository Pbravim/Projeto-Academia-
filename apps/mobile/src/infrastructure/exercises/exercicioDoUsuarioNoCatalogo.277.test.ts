import type { ExerciseSyncRow } from '@academia/contracts';
import { beforeEach, describe, expect, it } from 'vitest';

import { UpdateExerciseUseCase } from '../../application/exercises/use-cases/UpdateExerciseUseCase';
import { ExportarTreinoUseCase } from '../../application/treinos/use-cases/ExportarTreinoUseCase';
import { normalizeText } from '../../shared/utils/normalizeText';
import { createTestDatabase, createTestDatabaseAtVersion } from '../../test/db-setup';
import { migrations, splitSqlStatements } from '../persistence/sqlite/migrations';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';
import { SQLiteTreinoExercicioRepository } from '../treinos/SQLiteTreinoExercicioRepository';
import { SQLiteTreinoRepository } from '../treinos/SQLiteTreinoRepository';

import { ExerciseSeedLoader, type SeedExerciseEntry } from './ExerciseSeedLoader';
import { SQLiteAvisosExercicioRenomeado } from './SQLiteAvisosExercicioRenomeado';
import { SQLiteExerciseRepository } from './SQLiteExerciseRepository';

/** #277: o que o usuário criou ou editou sobrevive à atualização do catálogo, pela carga e pelo servidor. */

const T = '2026-12-01T10:00:00.000Z';
const FUTURO = '2099-01-01T00:00:00.000Z';

let db: SQLiteDatabaseClient;
let repo: SQLiteExerciseRepository;
let avisos: SQLiteAvisosExercicioRenomeado;

const doCatalogo = (id: string, name: string, extra: Partial<SeedExerciseEntry> = {}): SeedExerciseEntry => ({
  id, name, name_variations: [], group_muscles: ['Costas'], category: 'Composto', equipment: 'Barra', primary_equipment: null,
  secondary_equipment: null, movement_pattern: null, musculo_alvo: ['Dorsal'], stabilizers: [], execution_type: null,
  equivalent_alternatives: [], muscle_group_alternatives: [], ...extra,
});
const carregar = (versao: number, ...exercises: SeedExerciseEntry[]) => db.withTransaction(
  () => new ExerciseSeedLoader(repo).loadSeedFiles([{ catalog_version: versao, exercises }]),
);
const doServidor = (id: string, name: string, extra: Partial<ExerciseSyncRow> = {}): ExerciseSyncRow => ({
  id, name, normalizedName: normalizeText(name), groupMuscle: 'Costas', category: 'Composto', equipment: null, loadUnit: 'kg',
  isCustom: false, mediaOnline: null, mediaLocal: null, musculoAlvo: null, movementPattern: null, stabilizers: null,
  executionType: null, nameVariations: null, primaryEquipment: null, secondaryEquipment: null, catalogVersion: 9,
  trackingType: null, createdAt: T, updatedAt: FUTURO, deletedAt: null, ...extra,
});
const criarDoUsuario = (id: string, nome: string) => db.run(
  `INSERT INTO exercises (id, name, normalized_name, group_muscle, category, load_unit, is_custom, media_local, created_at, updated_at, dirty)
   VALUES (?, ?, ?, 'Costas', 'Isolado', 'kg', 1, 'file:///minha.mp4', ?, ?, 0)`, [id, nome, normalizeText(nome), T, T],
);
const editar = (id: string, mudanca: { name: string; category?: string; mediaLocal?: string }) =>
  new UpdateExerciseUseCase({ exerciseRepository: repo, now: () => new Date(T) })
    .execute({ id, groupMuscles: ['Costas'], category: 'Composto', equipment: 'Barra', ...mudanca });
const linha = (id: string) => db.getFirst<Record<string, unknown>>('SELECT * FROM exercises WHERE id = ?', [id]);
const nome = async (id: string) => (await linha(id))?.name;
const pares = async () => (await avisos.pendentes()).map((a) => [a.exercicioId, a.nomeAntigo, a.nomeNovo]);

beforeEach(() => {
  db = createTestDatabase();
  repo = new SQLiteExerciseRepository(db);
  avisos = new SQLiteAvisosExercicioRenomeado(db);
});

describe('exercício do catálogo editado pelo usuário', () => {
  const EDITADO = { name: 'Remada do Ze', group_muscle: 'Costas', category: 'Meu Jeito', equipment: 'Barra', editado_pelo_usuario: 1 };

  beforeEach(async () => {
    await carregar(1, doCatalogo('cat-a', 'Remada Teste'));
    await editar('cat-a', { name: 'Remada do Ze', category: 'Meu Jeito' });
  });

  it('a carga mantém o que ele vê e atualiza só tipo de registro, versão e mídia que falta', async () => {
    const nova = doCatalogo('cat-a', 'Remada Corrigida', {
      group_muscles: ['Ombros'], category: 'Outra', equipment: 'Cabo', musculo_alvo: ['Deltoide'], name_variations: ['Row'],
      stabilizers: ['Core'], tracking_type: 'reps_only', media_local: 'catalogo.gif',
    });
    await carregar(2, nova);
    await carregar(3, nova);

    expect(await linha('cat-a')).toMatchObject({
      ...EDITADO, normalized_name: 'remada do ze', musculo_alvo: '["Dorsal"]', name_variations: '[]', stabilizers: '[]',
      tracking_type: 'reps_only', catalog_version: 3, media_local: 'catalogo.gif',
    });
    expect(await pares()).toEqual([]);
  });

  it('o pull mantém o que ele vê, inclusive quando a linha já não está pendente', async () => {
    await db.run('UPDATE exercises SET dirty = 0');

    await repo.applyServerRows([doServidor('cat-a', 'Remada do Servidor', { trackingType: 'hold', deletedAt: FUTURO })]);

    expect(await linha('cat-a')).toMatchObject({ ...EDITADO, tracking_type: 'hold', catalog_version: 9, deleted_at: null });
  });

  it('mídia anexada e exclusão continuam como o usuário deixou', async () => {
    await repo.updateMedia('cat-a', null, 'file:///meu.mp4');
    await repo.delete('cat-a');

    await carregar(2, doCatalogo('cat-a', 'Remada Corrigida', { media_local: 'catalogo.gif' }));

    const depois = await linha('cat-a');
    expect(depois).toMatchObject({ ...EDITADO, media_local: 'file:///meu.mp4' });
    expect(depois?.deleted_at).not.toBeNull();
  });

  it('a marca não sobe no envio nem some numa gravação comum', async () => {
    await editar('cat-a', { name: 'Remada do Ze', category: 'Meu Jeito' });

    expect(await linha('cat-a')).toMatchObject({ editado_pelo_usuario: 1 });
    expect(await repo.getDirty()).toEqual([]);
  });

  it('o catálogo traz OUTRO exercício com o nome que ele deu: o dele ganha "(2)", uma vez só', async () => {
    const seeds = [doCatalogo('cat-a', 'Remada Teste'), doCatalogo('cat-b', 'Remada do Zé')];
    await carregar(2, ...seeds);
    await carregar(3, ...seeds);

    expect(await linha('cat-a')).toMatchObject({ ...EDITADO, name: 'Remada do Ze (2)' });
    expect(await linha('cat-b')).toMatchObject({ name: 'Remada do Zé', is_custom: 0, editado_pelo_usuario: 0 });
    expect(await pares()).toEqual([['cat-a', 'Remada do Ze', 'Remada do Ze (2)']]);
  });

  it('de um catálogo antigo, fora dos seeds: também é preservado, e o novo entra com o próprio ID', async () => {
    await carregar(2, doCatalogo('cat-b', 'Remada do Ze'));

    expect(await nome('cat-a')).toBe('Remada do Ze (2)');
    expect(await nome('cat-b')).toBe('Remada do Ze');
  });
});

describe('quando a edição liga a marca', () => {
  beforeEach(() => carregar(1, doCatalogo('cat-a', 'Remada Teste')));
  const marca = async (id: string) => (await linha(id))?.editado_pelo_usuario;

  it('salvar sem mudar nada, ou só trocar a mídia, não liga: as correções continuam chegando', async () => {
    await editar('cat-a', { name: 'Remada Teste', mediaLocal: 'file:///meu.mp4' });
    // `musculoAlvo` ausente na entrada mantém o gravado.
    expect(await marca('cat-a')).toBe(0);

    await carregar(2, doCatalogo('cat-a', 'Remada Corrigida'));
    expect(await linha('cat-a')).toMatchObject({ name: 'Remada Corrigida', media_local: 'file:///meu.mp4' });
  });

  it('baixar mídia não liga, e exercício criado pelo usuário não precisa dela', async () => {
    await repo.updateMedia('cat-a', 'https://x/a.gif', 'file:///a.gif');
    await criarDoUsuario('meu', 'Meu');
    await editar('meu', { name: 'Meu Novo' });

    expect(await marca('cat-a')).toBe(0);
    expect(await marca('meu')).toBe(0);
  });
});

describe('exercício criado pelo usuário com o nome de um que chega do catálogo', () => {
  it('ganha o primeiro sufixo livre, conserva a mídia e sobe para a conta com o nome novo', async () => {
    await criarDoUsuario('meu', 'Remáda Nova');
    await criarDoUsuario('meu-2', 'Remada Nova (2)');
    const seeds = [doCatalogo('cat-n', 'Remada Nova', { equivalent_alternatives: ['cat-o'] }), doCatalogo('cat-o', 'Remada Outra')];

    await carregar(1, ...seeds);
    await carregar(2, ...seeds);

    expect(await linha('meu')).toMatchObject({
      name: 'Remáda Nova (3)', normalized_name: 'remada nova (3)', is_custom: 1, media_local: 'file:///minha.mp4', dirty: 1,
    });
    expect(await nome('meu-2')).toBe('Remada Nova (2)');
    expect(await linha('cat-n')).toMatchObject({ name: 'Remada Nova', is_custom: 0, name_variations: '[]' });
    expect((await repo.listEquivalentAlternativas('cat-n')).map((e) => e.toPrimitives().id)).toEqual(['cat-o']);
    expect((await repo.getDirty()).map((e) => [e.id, e.name])).toEqual([['meu', 'Remáda Nova (3)']]);
    expect(await pares()).toEqual([['meu', 'Remáda Nova', 'Remáda Nova (3)']]);
  });

  it('treino e sessão seguem apontando para ele; o nome gravado no histórico não muda, e a exportação leva o novo', async () => {
    await criarDoUsuario('meu', 'Remada Nova');
    await db.run(`INSERT INTO treinos (id, name, created_at, updated_at) VALUES ('tr', 'A', ?, ?)`, [T, T]);
    await db.run(`INSERT INTO treino_exercicios (id, treino_id, exercicio_id, ordem) VALUES ('te', 'tr', 'meu', 1)`);
    await db.run(`INSERT INTO sessao_treinos (id, treino_id, treino_nome_snapshot, data_hora_inicio, status) VALUES ('st', 'tr', 'A', ?, 'finalizada')`, [T]);
    await db.run(
      `INSERT INTO sessao_exercicios (id, sessao_treino_id, exercicio_id, ordem, nome_snapshot, grupo_muscular_snapshot, categoria_snapshot, dirty)
       VALUES ('se', 'st', 'meu', 1, 'Remada Nova', 'Costas', 'Isolado', 0)`,
    );

    await carregar(1, doCatalogo('cat-n', 'Remada Nova'));

    expect(await db.getFirst(`SELECT exercicio_id FROM treino_exercicios WHERE id = 'te'`)).toEqual({ exercicio_id: 'meu' });
    expect(await db.getFirst(`SELECT exercicio_id, nome_snapshot, dirty FROM sessao_exercicios WHERE id = 'se'`))
      .toEqual({ exercicio_id: 'meu', nome_snapshot: 'Remada Nova', dirty: 0 });
    const exportado = await new ExportarTreinoUseCase({
      treinoRepository: new SQLiteTreinoRepository(db), treinoExercicioRepository: new SQLiteTreinoExercicioRepository(db), exerciseRepository: repo,
    }).execute('tr');
    expect(JSON.stringify(exportado)).toContain('Remada Nova (2)');
  });

  it('a linha de catálogo do servidor segue a mesma regra, e repetir o pull não renomeia de novo', async () => {
    await criarDoUsuario('meu', 'Remada Nova');

    await repo.applyServerRows([doServidor('cat-n', 'Remada Nova')]);
    await repo.applyServerRows([doServidor('cat-n', 'Remada Nova')]);

    expect(await linha('meu')).toMatchObject({ name: 'Remada Nova (2)', dirty: 1 });
    expect(await nome('cat-n')).toBe('Remada Nova');
    expect(await pares()).toEqual([['meu', 'Remada Nova', 'Remada Nova (2)']]);
  });

  it('a linha antiga dele, ainda com o nome velho no servidor, não desfaz a renomeação pendente', async () => {
    await criarDoUsuario('meu', 'Remada Nova');
    await carregar(1, doCatalogo('cat-n', 'Remada Nova'));

    await repo.applyServerRows([doServidor('meu', 'Remada Nova', { isCustom: true, updatedAt: T })]);

    expect(await linha('meu')).toMatchObject({ name: 'Remada Nova (2)', dirty: 1 });
    expect(await nome('cat-n')).toBe('Remada Nova');
  });

  it('linha do servidor que perde para a do aparelho não tira o nome de ninguém', async () => {
    await carregar(1, doCatalogo('cat-n', 'Remada Velha'));
    await repo.updateMedia('cat-n', null, 'file:///a.gif');
    await criarDoUsuario('meu', 'Remada Nova');

    await repo.applyServerRows([doServidor('cat-n', 'Remada Nova', { updatedAt: T })]);

    expect(await nome('meu')).toBe('Remada Nova');
    expect(await pares()).toEqual([]);
  });

  it('o do catálogo está excluído (aqui ou no servidor): o do usuário fica com o nome', async () => {
    await carregar(1, doCatalogo('cat-n', 'Remada Velha'));
    await repo.delete('cat-n');
    await criarDoUsuario('meu', 'Remada Nova');
    await criarDoUsuario('meu-2', 'Puxada Nova');

    await carregar(2, doCatalogo('cat-n', 'Remada Nova'));
    await repo.applyServerRows([doServidor('cat-p', 'Puxada Nova', { deletedAt: FUTURO })]);

    expect(await linha('meu')).toMatchObject({ name: 'Remada Nova', dirty: 0 });
    expect(await linha('meu-2')).toMatchObject({ name: 'Puxada Nova', dirty: 0 });
    expect(await pares()).toEqual([]);
  });
});

describe('o "(catálogo)" da regra anterior', () => {
  it('quem já tinha o par instalado: na próxima carga o do catálogo recupera o nome e o do usuário vira "(2)", com aviso', async () => {
    await carregar(1, doCatalogo('cat-n', 'Remada Nova'));
    await db.run(`UPDATE exercises SET name = 'Remada Nova (catálogo)', normalized_name = 'remada nova (catalogo)', name_variations = '["Remada Nova"]' WHERE id = 'cat-n'`);
    await criarDoUsuario('meu', 'Remada Nova');

    await carregar(2, doCatalogo('cat-n', 'Remada Nova'));

    expect(await linha('meu')).toMatchObject({ name: 'Remada Nova (2)', dirty: 1 });
    expect(await linha('cat-n')).toMatchObject({ name: 'Remada Nova', normalized_name: 'remada nova', name_variations: '[]' });
    expect(await pares()).toEqual([['meu', 'Remada Nova', 'Remada Nova (2)']]);
  });

  it('do catálogo excluído com o "(catálogo)" também ocupado: usa o ID, a carga não falha, e o nome volta quando é largado', async () => {
    await carregar(1, doCatalogo('cat-n', 'Remada Velha'));
    await repo.delete('cat-n');
    await criarDoUsuario('meu', 'Remada Nova');
    await criarDoUsuario('meu-2', 'Remada Nova (catalogo)');

    await carregar(2, doCatalogo('cat-n', 'Remada Nova'));

    expect(await nome('cat-n')).toBe('Remada Nova (catálogo cat-n)');
    expect(await nome('meu')).toBe('Remada Nova');
    expect(await nome('meu-2')).toBe('Remada Nova (catalogo)');
    await repo.delete('meu');
    expect(await nome('cat-n')).toBe('Remada Nova');
  });
});

describe('avisos pendentes', () => {
  beforeEach(async () => {
    await criarDoUsuario('meu-a', 'Remada A');
    await criarDoUsuario('meu-b', 'Remada B');
    await carregar(1, doCatalogo('cat-a', 'Remada A'), doCatalogo('cat-b', 'Remada B'));
  });

  it('sobrevivem a reabrir o app e dispensar tira só os vistos', async () => {
    const depoisDeReabrir = new SQLiteAvisosExercicioRenomeado(db);
    const [a] = await depoisDeReabrir.pendentes();
    await depoisDeReabrir.dispensar([a]);

    expect(await pares()).toEqual([['meu-b', 'Remada B', 'Remada B (2)']]);
  });

  it('renomeado outra vez antes de ver: o aviso vai do nome conhecido ao atual', async () => {
    await carregar(2, doCatalogo('cat-a', 'Remada A'), doCatalogo('cat-b', 'Remada B'), doCatalogo('cat-c', 'Remada A (2)'));

    expect(await pares()).toContainEqual(['meu-a', 'Remada A', 'Remada A (2) (2)']);
  });

  it('some quando o usuário exclui o exercício ou troca o nome', async () => {
    await repo.delete('meu-a');
    await editar('meu-b', { name: 'Outro Nome' });

    expect(await pares()).toEqual([]);
  });

  it('o nome trocado em outro aparelho também encerra o aviso; o retorno do próprio envio, não', async () => {
    const doUsuario = (id: string, name: string) => doServidor(id, name, { isCustom: true });
    await repo.applyServerRows([doUsuario('meu-a', 'Remada A (2)'), doUsuario('meu-b', 'Outro Nome')]);

    expect(await pares()).toEqual([['meu-a', 'Remada A', 'Remada A (2)']]);
  });

  it('a carga desfeita não deixa nome trocado nem aviso', async () => {
    await criarDoUsuario('meu-c', 'Remada C');
    await expect(db.withTransaction(async () => {
      await new ExerciseSeedLoader(repo).loadSeedFile({ catalog_version: 3, exercises: [doCatalogo('cat-c', 'Remada C')] });
      throw new Error('caiu');
    })).rejects.toThrow('caiu');

    expect(await nome('meu-c')).toBe('Remada C');
    expect(await pares()).toHaveLength(2);
  });

  it('avisa quem acompanha até cancelar', () => {
    let vezes = 0;
    const parar = avisos.acompanhar(() => { vezes += 1; });
    avisos.notificar();
    parar();
    avisos.notificar();

    expect(vezes).toBe(1);
  });
});

describe('migração em banco já povoado', () => {
  const PASSO = migrations.findIndex((m) => m.includes('editado_pelo_usuario'));

  it('só acrescenta: linhas intactas e sem marca; repetir é inofensivo', async () => {
    const antigo = createTestDatabaseAtVersion(PASSO);
    await antigo.run(
      `INSERT INTO exercises (id, name, normalized_name, group_muscle, category, load_unit, is_custom, media_local, created_at, updated_at, dirty)
       VALUES ('meu', 'Meu', 'meu', 'Costas', 'Isolado', 'kg', 1, 'file:///m.mp4', ?, ?, 1)`, [T, T],
    );
    await antigo.run(`UPDATE exercises SET name = 'Editado Antes', normalized_name = 'editado antes', dirty = 1 WHERE id = 'seed-ex-045'`);
    const antes = await antigo.getAll<Record<string, unknown>>('SELECT * FROM exercises ORDER BY id');

    for (let vez = 0; vez < 2; vez += 1) {
      for (const comando of splitSqlStatements(migrations[PASSO])) {
        // Como o executor do app: só "coluna já existe" é ignorado.
        await antigo.exec(comando).catch((erro: unknown) => { if (!/duplicate column name/i.test(String(erro))) throw erro; });
      }
      expect(await antigo.getAll('SELECT * FROM exercises ORDER BY id')).toEqual(antes.map((l) => ({ ...l, editado_pelo_usuario: 0, nome_antes_do_catalogo: null })));
    }
    expect(antes.length).toBeGreaterThan(1);
    expect(await antigo.getAll('PRAGMA foreign_key_check')).toEqual([]);
  });
});
