import { describe, expect, it, vi } from 'vitest';

import { Exercise } from '../../domain/exercises/entities/Exercise';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { SQLiteExerciseRepository } from './SQLiteExerciseRepository';

function linha(id: string, name: string) {
  return {
    id, name, normalized_name: name.toLowerCase(), group_muscle: '["Peito"]', category: 'Composto',
    equipment: '', load_unit: 'kg', is_custom: 0, created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z', media_online: null, media_local: null,
    musculo_alvo: null, movement_pattern: null, stabilizers: null, execution_type: null,
    name_variations: null, primary_equipment: null, secondary_equipment: null,
    catalog_version: 1, tracking_type: null,
  };
}

function makeDb(linhas: unknown[] = [linha('ex-1', 'Supino')]) {
  const getAll = vi.fn().mockResolvedValue(linhas);
  const db = {
    getAll,
    getFirst: vi.fn().mockResolvedValue(null),
    run: vi.fn().mockResolvedValue(undefined),
    exec: vi.fn().mockResolvedValue(undefined),
    runWithChanges: vi.fn().mockResolvedValue(0),
    withTransaction: vi.fn((fn: () => Promise<unknown>) => fn()),
  } as unknown as SQLiteDatabaseClient;
  return { db, getAll };
}

const novoExercicio = () =>
  Exercise.create({ id: 'ex-9', name: 'Rosca', groupMuscles: ['Biceps'], createdAt: new Date('2026-01-01') });

describe('SQLiteExerciseRepository — catálogo em memória', () => {
  it('lê o catálogo do banco uma vez só enquanto nada muda', async () => {
    const { db, getAll } = makeDb();
    const repo = new SQLiteExerciseRepository(db);

    const primeira = await repo.list();
    const segunda = await repo.list();

    expect(getAll).toHaveBeenCalledOnce();
    expect(segunda).toBe(primeira);
    expect(segunda.map((e) => e.toPrimitives().id)).toEqual(['ex-1']);
  });

  it.each([
    ['save', (repo: SQLiteExerciseRepository) => repo.save(novoExercicio())],
    ['delete', (repo: SQLiteExerciseRepository) => repo.delete('ex-1')],
    ['updateMedia', (repo: SQLiteExerciseRepository) => repo.updateMedia('ex-1', 'https://m', null)],
    ['upsertCatalogExercise', (repo: SQLiteExerciseRepository) => repo.upsertCatalogExercise(novoExercicio(), [], [])],
    ['applyServerRows', (repo: SQLiteExerciseRepository) => repo.applyServerRows([])],
  ])('volta a ler do banco depois de %s', async (_nome, mudar) => {
    const { db, getAll } = makeDb();
    const repo = new SQLiteExerciseRepository(db);

    await repo.list();
    await mudar(repo);
    await repo.list();

    expect(getAll).toHaveBeenCalledTimes(2);
  });

  it('descarta o catálogo mesmo quando a gravação falha', async () => {
    const { db, getAll } = makeDb();
    const repo = new SQLiteExerciseRepository(db);
    await repo.list();
    (db.run as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('disco cheio'));

    await expect(repo.delete('ex-1')).rejects.toThrow('disco cheio');
    await repo.list();

    expect(getAll).toHaveBeenCalledTimes(2);
  });

  it('não guarda uma leitura que começou antes de uma gravação', async () => {
    const { db, getAll } = makeDb();
    let liberar: (linhas: unknown[]) => void = () => {};
    getAll.mockReturnValueOnce(new Promise((resolve) => { liberar = resolve; }));
    const repo = new SQLiteExerciseRepository(db);

    const leituraAntiga = repo.list();
    await repo.delete('ex-1');
    liberar([linha('ex-1', 'Supino')]);
    await leituraAntiga;
    await repo.list();

    expect(getAll).toHaveBeenCalledTimes(2);
  });

  it('a leitura paginada não usa nem alimenta o catálogo em memória', async () => {
    const { db, getAll } = makeDb();
    const repo = new SQLiteExerciseRepository(db);

    await repo.list({ limit: 10 });
    await repo.list({ limit: 10 });
    await repo.list();

    expect(getAll).toHaveBeenCalledTimes(3);
  });
});
