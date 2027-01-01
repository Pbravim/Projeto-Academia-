/// <reference types="vite/client" />
import { beforeEach, describe, expect, it } from 'vitest';

import { normalizeText } from '../../shared/utils/normalizeText';
import { createTestDatabase } from '../../test/db-setup';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { ExerciseSeedLoader, type SeedFile } from './ExerciseSeedLoader';
import { SQLiteExerciseRepository } from './SQLiteExerciseRepository';

/**
 * Aparelho que JÁ tem o catálogo instalado recebendo exercícios renomeados e
 * novos. O boot recarrega os seeds quando a assinatura muda; aqui roda a mesma
 * carga (seeds reais, migrações reais, uma transação) sobre um banco com dados.
 */

const T = '2026-12-01T10:00:00.000Z';
const NOMES_ANTIGOS: Record<string, string> = {
  'seed-ex-038': 'Leg Curl',
  'gif-ex-074': 'Elevacao Bilateral na Maquina',
  'gif-ex-077': 'Elevacao Unilateral no Cross',
  'gif-ex-082': 'Rosca Alternada Biarticular',
  'gif-ex-067': 'Voador Invertido',
  'gif-ex-069': 'Desenvolvimento com Rotacao',
};
const NOVOS = Array.from({ length: 12 }, (_, i) => `seed-ex-${412 + i}`);

const modulos = import.meta.glob('./seeds/*.json', { eager: true }) as Record<string, { default: SeedFile }>;
const seedsAtuais = Object.values(modulos).map((m) => m.default).filter((f) => Array.isArray(f.exercises));
const seedsAntigos: SeedFile[] = seedsAtuais.map((arquivo) => ({
  catalog_version: 0,
  exercises: arquivo.exercises
    .filter((e) => !NOVOS.includes(e.id))
    .map((e) => ({ ...e, name: NOMES_ANTIGOS[e.id] ?? e.name })),
}));

let db: SQLiteDatabaseClient;
let repo: SQLiteExerciseRepository;
let loader: ExerciseSeedLoader;

const atualizar = () => db.withTransaction(() => loader.loadSeedFiles(seedsAtuais));
const linha = (id: string) => db.getFirst<{ name: string; is_custom: number; deleted_at: string | null; name_variations: string | null }>(
  'SELECT name, is_custom, deleted_at, name_variations FROM exercises WHERE id = ?', [id],
);
const criarPersonalizado = (id: string, nome: string, excluidoEm: string | null = null) => db.run(
  `INSERT INTO exercises (id, name, normalized_name, group_muscle, category, load_unit, is_custom, created_at, updated_at, deleted_at, dirty)
   VALUES (?, ?, ?, 'Posterior', 'Isolado', 'kg', 1, ?, ?, ?, 0)`,
  [id, nome, normalizeText(nome), T, T, excluidoEm],
);

beforeEach(async () => {
  db = createTestDatabase();
  repo = new SQLiteExerciseRepository(db);
  loader = new ExerciseSeedLoader(repo);
  await db.withTransaction(() => loader.loadSeedFiles(seedsAntigos));
});

describe('atualização do catálogo em aparelho já instalado', () => {
  it('renomeia pelo mesmo ID e acrescenta os 12 novos, sem tocar em treino, histórico e personalizado', async () => {
    await criarPersonalizado('meu-1', 'Meu Exercicio');
    await db.run(`INSERT INTO treinos (id, name, created_at, updated_at) VALUES ('tr-1', 'Pernas', ?, ?)`, [T, T]);
    await db.run(`INSERT INTO treino_exercicios (id, treino_id, exercicio_id, ordem) VALUES ('te-1', 'tr-1', 'seed-ex-038', 1)`);
    await db.run(
      `INSERT INTO sessao_treinos (id, treino_id, treino_nome_snapshot, data_hora_inicio, data_hora_fim, status, updated_at, dirty)
       VALUES ('st-1', 'tr-1', 'Pernas', ?, ?, 'finalizada', ?, 0)`, [T, T, T],
    );
    await db.run(
      `INSERT INTO sessao_exercicios (id, sessao_treino_id, exercicio_id, ordem, nome_snapshot, grupo_muscular_snapshot, categoria_snapshot, updated_at, dirty)
       VALUES ('se-1', 'st-1', 'seed-ex-038', 1, 'Leg Curl', 'Posterior', 'Isolado', ?, 0)`, [T],
    );
    const antes = await db.getFirst<{ n: number }>('SELECT COUNT(*) AS n FROM exercises');
    const midia = await db.getFirst<{ media_local: string | null }>(`SELECT media_local FROM exercises WHERE id = 'seed-ex-038'`);
    expect((await linha('seed-ex-038'))?.name).toBe('Leg Curl');

    await atualizar();

    for (const [id, antigo] of Object.entries(NOMES_ANTIGOS)) {
      const depois = await linha(id);
      expect(depois?.name).not.toBe(antigo);
      expect(JSON.parse(depois?.name_variations ?? '[]')).toContain(antigo);
    }
    for (const id of NOVOS) expect(await linha(id)).toMatchObject({ is_custom: 0, deleted_at: null });
    expect((await db.getFirst<{ n: number }>('SELECT COUNT(*) AS n FROM exercises'))?.n).toBe((antes?.n ?? 0) + 12);
    expect(await linha('meu-1')).toMatchObject({ name: 'Meu Exercicio', is_custom: 1, deleted_at: null });
    expect(midia?.media_local).toBeTruthy();
    expect(await db.getFirst(`SELECT media_local FROM exercises WHERE id = 'seed-ex-038'`)).toEqual(midia);
    expect(await db.getFirst(`SELECT exercicio_id FROM treino_exercicios WHERE id = 'te-1'`)).toEqual({ exercicio_id: 'seed-ex-038' });
    expect(await db.getFirst(`SELECT exercicio_id, nome_snapshot FROM sessao_exercicios WHERE id = 'se-1'`))
      .toEqual({ exercicio_id: 'seed-ex-038', nome_snapshot: 'Leg Curl' });
  });

  it('personalizado ativo com o nome novo fica intacto; o do catálogo mantém o nome antigo e é achado pelo novo', async () => {
    await criarPersonalizado('meu-mesa', 'Mesa Flexora');

    await atualizar();

    expect(await linha('meu-mesa')).toMatchObject({ name: 'Mesa Flexora', is_custom: 1, deleted_at: null });
    const catalogo = await linha('seed-ex-038');
    expect(catalogo?.name).toBe('Leg Curl');
    expect(JSON.parse(catalogo?.name_variations ?? '[]')).toContain('Mesa Flexora');
    // O restante da atualização chega mesmo assim.
    expect((await linha('gif-ex-069'))?.name).toBe('Desenvolvimento Arnold');
    expect(await linha('seed-ex-423')).not.toBeNull();
  });

  it('personalizado EXCLUÍDO com o nome de um renomeado ou de um novo não trava a atualização', async () => {
    await criarPersonalizado('velho-1', 'Mesa Flexora', T);
    await criarPersonalizado('velho-2', 'Cadeira Extensora Unilateral', T);

    await atualizar();

    expect((await linha('seed-ex-038'))?.name).toBe('Mesa Flexora');
    expect(await linha('seed-ex-414')).toMatchObject({ name: 'Cadeira Extensora Unilateral', is_custom: 0 });
    expect(await linha('velho-1')).toMatchObject({ is_custom: 1, deleted_at: T });
    expect(await linha('velho-2')).toMatchObject({ is_custom: 1, deleted_at: T });
  });

  it('personalizado ativo com o nome de um exercício novo continua sendo o do usuário, sem duplicar', async () => {
    await criarPersonalizado('meu-leg', 'Leg Press Horizontal');

    await atualizar();

    expect(await linha('meu-leg')).toMatchObject({ name: 'Leg Press Horizontal', is_custom: 1 });
    expect(await linha('seed-ex-412')).toBeNull();
    expect(await linha('seed-ex-413')).not.toBeNull();
  });
});

describe('sincronização com um servidor de catálogo mais antigo', () => {
  const doServidor = (versao: number) => ({
    id: 'seed-ex-038', name: 'Leg Curl', normalizedName: 'leg curl', groupMuscle: 'Posterior', category: 'Isolado',
    equipment: 'Maquina', loadUnit: 'kg', isCustom: false, mediaOnline: null, mediaLocal: null, musculoAlvo: null,
    movementPattern: null, stabilizers: null, executionType: null, nameVariations: null, primaryEquipment: null,
    secondaryEquipment: null, catalogVersion: versao, trackingType: null, createdAt: T, updatedAt: T, deletedAt: null,
  });

  it('não desfaz o nome novo nem mexe no personalizado que usa o nome antigo', async () => {
    await atualizar();
    await criarPersonalizado('meu-curl', 'Leg Curl');

    await repo.applyServerRows([doServidor(1)]);

    expect((await linha('seed-ex-038'))?.name).toBe('Mesa Flexora');
    expect((await linha('meu-curl'))?.name).toBe('Leg Curl');
  });

  it('aceita a linha do servidor com a mesma versão ou mais nova', async () => {
    await atualizar();

    await repo.applyServerRows([{ ...doServidor(99), name: 'Nome Futuro', normalizedName: 'nome futuro', updatedAt: '2099-01-01T00:00:00.000Z' }]);

    expect((await linha('seed-ex-038'))?.name).toBe('Nome Futuro');
  });
});
