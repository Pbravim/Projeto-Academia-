/// <reference types="vite/client" />
import { beforeEach, describe, expect, it } from 'vitest';

import { UpdateExerciseUseCase } from '../../application/exercises/use-cases/UpdateExerciseUseCase';
import { normalizeText } from '../../shared/utils/normalizeText';
import { createTestDatabase } from '../../test/db-setup';
import { exercisePlaceholder, resolveFullMediaSource, resolveThumbSourceOrPlaceholder } from '../../ui/shared/exerciseMedia';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { ExerciseSeedLoader, type SeedFile } from './ExerciseSeedLoader';
import { SQLiteAvisosExercicioRenomeado } from './SQLiteAvisosExercicioRenomeado';
import { SQLiteExerciseRepository } from './SQLiteExerciseRepository';

/** #301: aparelho com o catálogo anterior recebendo o desenvolvimento com halteres em pé (seeds e migrações reais). */

const T = '2026-12-01T10:00:00.000Z';
const EM_PE = 'seed-ex-424';
const SENTADO = 'seed-ex-016';
const MILITAR = 'seed-ex-015';

const modulos = import.meta.glob('./seeds/*.json', { eager: true }) as Record<string, { default: SeedFile }>;
const seedsAtuais = Object.values(modulos).map((m) => m.default).filter((f) => Array.isArray(f.exercises));
const ehOmbros = (arquivo: SeedFile) => arquivo.exercises.some((e) => e.id === EM_PE);
const VERSAO_ANTERIOR = 2;
const semEle = (ids: string[]) => ids.filter((id) => id !== EM_PE);
const seedsAnteriores: SeedFile[] = seedsAtuais.map((arquivo) => (ehOmbros(arquivo) ? {
  catalog_version: VERSAO_ANTERIOR,
  exercises: arquivo.exercises.filter((e) => e.id !== EM_PE)
    .map((e) => ({ ...e, equivalent_alternatives: semEle(e.equivalent_alternatives) })),
} : arquivo));

let db: SQLiteDatabaseClient;
let repo: SQLiteExerciseRepository;

const carregar = (seeds: SeedFile[]) => db.withTransaction(() => new ExerciseSeedLoader(repo).loadSeedFiles(seeds));
const linha = (id: string) => db.getFirst<Record<string, unknown>>('SELECT * FROM exercises WHERE id = ?', [id]);
const total = async () => (await db.getFirst<{ n: number }>('SELECT COUNT(*) AS n FROM exercises'))?.n ?? 0;
const equivalentes = async (id: string) => (await repo.listEquivalentAlternativas(id)).map((e) => e.toPrimitives().id).sort();

beforeEach(async () => {
  db = createTestDatabase();
  repo = new SQLiteExerciseRepository(db);
  await carregar(seedsAnteriores);
});

describe('catálogo anterior recebendo o exercício em pé (#301)', () => {
  it('a versão do arquivo de ombros subiu, para o aparelho e o servidor verem a mudança', () => {
    expect(seedsAtuais.find(ehOmbros)?.catalog_version).toBeGreaterThan(VERSAO_ANTERIOR);
  });

  it('chega uma vez só, ligado ao sentado e ao militar nos dois sentidos', async () => {
    const antes = await total();
    expect(await linha(EM_PE)).toBeNull();

    await carregar(seedsAtuais);
    await carregar(seedsAtuais);

    expect(await total()).toBe(antes + 1);
    expect(await linha(EM_PE)).toMatchObject({
      name: 'Desenvolvimento com Halteres em Pe', is_custom: 0, deleted_at: null, secondary_equipment: null, tracking_type: 'reps_load',
    });
    expect(await equivalentes(EM_PE)).toEqual([MILITAR, SENTADO]);
    expect(await equivalentes(SENTADO)).toContain(EM_PE);
    expect(await equivalentes(MILITAR)).toContain(EM_PE);
  });

  it('fica sem mídia e mostra a imagem neutra; o sentado segue com a dele', async () => {
    const doSentado = (await linha(SENTADO))?.media_local as string;

    await carregar(seedsAtuais);

    const emPe = await linha(EM_PE);
    expect(emPe).toMatchObject({ media_local: null, media_online: null });
    expect(resolveFullMediaSource(emPe?.media_local as null)).toBeNull();
    expect(resolveThumbSourceOrPlaceholder(emPe?.media_local as null, EM_PE)).toBe(exercisePlaceholder);
    expect(doSentado).toBeTruthy();
    expect((await linha(SENTADO))?.media_local).toBe(doSentado);
  });

  it('o sentado editado pelo usuário continua como ele deixou', async () => {
    await new UpdateExerciseUseCase({ exerciseRepository: repo, now: () => new Date(T) }).execute({
      id: SENTADO, name: 'Meu Desenvolvimento', groupMuscles: ['Ombros'], category: 'Meu Jeito', equipment: 'Haltere',
    });

    await carregar(seedsAtuais);

    expect(await linha(SENTADO)).toMatchObject({ name: 'Meu Desenvolvimento', category: 'Meu Jeito', editado_pelo_usuario: 1 });
    expect(await linha(EM_PE)).toMatchObject({ name: 'Desenvolvimento com Halteres em Pe', is_custom: 0 });
  });

  it('exercício do usuário com o mesmo nome vira "(2)" com aviso e continua no treino', async () => {
    const nome = 'Desenvolvimento com Halteres em Pé';
    await db.run(
      `INSERT INTO exercises (id, name, normalized_name, group_muscle, category, load_unit, is_custom, media_local, created_at, updated_at, dirty)
       VALUES ('meu-em-pe', ?, ?, 'Ombros', 'Meu Jeito', 'kg', 1, 'file:///meu.mp4', ?, ?, 0)`, [nome, normalizeText(nome), T, T],
    );
    await db.run(`INSERT INTO treinos (id, name, created_at, updated_at) VALUES ('tr-1', 'Ombros', ?, ?)`, [T, T]);
    await db.run(`INSERT INTO treino_exercicios (id, treino_id, exercicio_id, ordem) VALUES ('te-1', 'tr-1', 'meu-em-pe', 1)`);

    await carregar(seedsAtuais);
    await carregar(seedsAtuais);

    expect(await linha('meu-em-pe')).toMatchObject({
      name: `${nome} (2)`, is_custom: 1, category: 'Meu Jeito', media_local: 'file:///meu.mp4', deleted_at: null, dirty: 1,
    });
    expect(await linha(EM_PE)).toMatchObject({ name: 'Desenvolvimento com Halteres em Pe', is_custom: 0 });
    expect(await new SQLiteAvisosExercicioRenomeado(db).pendentes())
      .toEqual([{ exercicioId: 'meu-em-pe', nomeAntigo: nome, nomeNovo: `${nome} (2)` }]);
    expect(await db.getFirst(`SELECT exercicio_id FROM treino_exercicios WHERE id = 'te-1'`)).toEqual({ exercicio_id: 'meu-em-pe' });
  });
});
