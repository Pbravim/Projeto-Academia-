import { beforeEach, describe, expect, it } from 'vitest';

import { Exercise, type ExercisePrimitives } from '../../domain/exercises/entities/Exercise';
import { createTestDatabase } from '../../test/db-setup';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { ExerciseSeedLoader, type SeedExerciseEntry, type SeedFile } from './ExerciseSeedLoader';
import { SQLiteExerciseRepository } from './SQLiteExerciseRepository';

/**
 * #137: upsertCatalogExercise não levava media_online/media_local a um
 * exercício de catálogo que já existia no aparelho — o DO UPDATE dos dois
 * ramos de conflito (id e normalized_name) simplesmente não citava as colunas.
 *
 * Regra da correção: a mídia do catálogo PREENCHE o que está vazio e nunca
 * substitui um valor já gravado. O schema não registra a origem da mídia, então
 * um valor existente pode ser do usuário (arquivo da galeria, download, URL
 * própria) e não há como distingui-lo de um valor antigo do catálogo.
 */

const URL_CATALOGO = 'https://cdn.exemplo.test/catalogo/supino-novo.mp4';
const CHAVE_CATALOGO = 'PEITORAL (1)/supino-novo.gif';
const ARQUIVO_USUARIO = 'file:///data/user/0/app/files/exercises/cat-137-a.mp4';
const URL_USUARIO = 'https://www.youtube.com/watch?v=video-do-usuario';

let db: SQLiteDatabaseClient;
let repo: SQLiteExerciseRepository;

function catalogo(overrides: Partial<ExercisePrimitives> = {}): Exercise {
  return Exercise.restore({
    id: 'cat-137-a',
    name: 'Supino Teste 137',
    normalizedName: 'supino teste 137',
    groupMuscles: ['Peito'],
    category: 'Composto',
    equipment: null,
    loadUnit: 'kg',
    isCustom: false,
    createdAt: '2024-01-01T00:00:00.000Z',
    updatedAt: '2024-01-01T00:00:00.000Z',
    mediaOnline: null,
    mediaLocal: null,
    musculoAlvo: ['Peitoral maior'],
    movementPattern: 'Horizontal Push',
    stabilizers: [],
    executionType: 'Bilateral',
    nameVariations: [],
    primaryEquipment: 'Barbell',
    secondaryEquipment: null,
    catalogVersion: 1,
    trackingType: 'reps_load',
    ...overrides,
  });
}

async function midia(id: string) {
  return db.getFirst<{ media_online: string | null; media_local: string | null; dirty: number; name: string }>(
    'SELECT media_online, media_local, dirty, name FROM exercises WHERE id = ?',
    [id]
  );
}

beforeEach(() => {
  db = createTestDatabase();
  repo = new SQLiteExerciseRepository(db);
});

describe('#137 — upsertCatalogExercise leva mídia nova a exercício já existente', () => {
  it('preenche media_online e media_local de um exercício de catálogo que já existia sem mídia', async () => {
    await repo.upsertCatalogExercise(catalogo(), [], []);
    expect(await midia('cat-137-a')).toMatchObject({ media_online: null, media_local: null });

    // Atualização do catálogo: a curadoria (#30) preencheu a mídia no seed.
    await repo.upsertCatalogExercise(
      catalogo({ mediaOnline: URL_CATALOGO, mediaLocal: CHAVE_CATALOGO, catalogVersion: 2 }),
      [],
      []
    );

    expect(await midia('cat-137-a')).toMatchObject({
      media_online: URL_CATALOGO,
      media_local: CHAVE_CATALOGO,
    });
  });

  it('preenche a mídia também quando o conflito é por nome (mesmo nome sob outro id)', async () => {
    await repo.upsertCatalogExercise(catalogo({ id: 'legado-137' }), [], []);

    await repo.upsertCatalogExercise(
      catalogo({ id: 'cat-137-novo-id', mediaOnline: URL_CATALOGO, mediaLocal: CHAVE_CATALOGO }),
      [],
      []
    );

    expect(await midia('legado-137')).toMatchObject({
      media_online: URL_CATALOGO,
      media_local: CHAVE_CATALOGO,
    });
    expect(await midia('cat-137-novo-id')).toBeNull();
  });

  it('a mídia nova chega pelo caminho real do boot (ExerciseSeedLoader, dois carregamentos)', async () => {
    const entrada: SeedExerciseEntry = {
      id: 'cat-137-a',
      name: 'Supino Teste 137',
      name_variations: [],
      group_muscles: ['Peito'],
      category: 'Composto',
      equipment: null,
      primary_equipment: 'Barbell',
      secondary_equipment: null,
      movement_pattern: 'Horizontal Push',
      musculo_alvo: ['Peitoral maior'],
      stabilizers: [],
      execution_type: 'Bilateral',
      equivalent_alternatives: [],
      muscle_group_alternatives: [],
    };
    const semMidia: SeedFile = { catalog_version: 1, exercises: [entrada] };
    const comMidia: SeedFile = {
      catalog_version: 2,
      exercises: [{ ...entrada, media_online: URL_CATALOGO, media_local: CHAVE_CATALOGO }],
    };
    const loader = new ExerciseSeedLoader(repo);

    await loader.loadSeedFiles([semMidia]);
    await loader.loadSeedFiles([comMidia]);

    const p = (await repo.findById('cat-137-a'))!.toPrimitives();
    expect(p.mediaOnline).toBe(URL_CATALOGO);
    expect(p.mediaLocal).toBe(CHAVE_CATALOGO);
  });

  it('a mídia nova aparece como pendente de download quando só a URL foi preenchida', async () => {
    await repo.upsertCatalogExercise(catalogo(), [], []);

    await repo.upsertCatalogExercise(catalogo({ mediaOnline: URL_CATALOGO }), [], []);

    expect(await repo.listComMidiaPendente()).toContainEqual({
      id: 'cat-137-a',
      mediaOnline: URL_CATALOGO,
    });
  });
});

describe('#137 — a atualização do catálogo não sobrescreve dados do usuário', () => {
  it('mantém o arquivo e a URL que o usuário colocou num exercício de catálogo', async () => {
    await repo.upsertCatalogExercise(catalogo(), [], []);
    await repo.updateMedia('cat-137-a', URL_USUARIO, ARQUIVO_USUARIO);

    await repo.upsertCatalogExercise(
      catalogo({ mediaOnline: URL_CATALOGO, mediaLocal: CHAVE_CATALOGO, catalogVersion: 2 }),
      [],
      []
    );

    expect(await midia('cat-137-a')).toMatchObject({
      media_online: URL_USUARIO,
      media_local: ARQUIVO_USUARIO,
    });
  });

  it('mantém o arquivo do usuário mesmo depois de o sync limpar o dirty', async () => {
    await repo.upsertCatalogExercise(catalogo(), [], []);
    await repo.updateMedia('cat-137-a', null, ARQUIVO_USUARIO);
    // O push do sync zera dirty de todas as linhas — dirty não serve de marca de "é do usuário".
    await db.run('UPDATE exercises SET dirty = 0 WHERE dirty = 1');

    await repo.upsertCatalogExercise(
      catalogo({ mediaOnline: URL_CATALOGO, mediaLocal: CHAVE_CATALOGO }),
      [],
      []
    );

    expect(await midia('cat-137-a')).toMatchObject({
      media_online: URL_CATALOGO, // estava vazio: o catálogo preenche
      media_local: ARQUIVO_USUARIO, // já tinha valor: fica o do usuário
    });
  });

  it('seed sem mídia não apaga a mídia que o exercício já tem', async () => {
    await repo.upsertCatalogExercise(
      catalogo({ mediaOnline: URL_CATALOGO, mediaLocal: CHAVE_CATALOGO }),
      [],
      []
    );

    await repo.upsertCatalogExercise(catalogo({ catalogVersion: 2 }), [], []);

    expect(await midia('cat-137-a')).toMatchObject({
      media_online: URL_CATALOGO,
      media_local: CHAVE_CATALOGO,
    });
  });

  it('seed sem mídia não apaga o GIF embutido pelas migrations (seed-ex-001)', async () => {
    const antes = await midia('seed-ex-001');
    expect(antes?.media_local).toBeTruthy();

    await repo.upsertCatalogExercise(
      catalogo({ id: 'seed-ex-001', name: antes!.name, normalizedName: antes!.name.toLowerCase() }),
      [],
      []
    );

    expect((await midia('seed-ex-001'))?.media_local).toBe(antes!.media_local);
  });

  it('não toca na mídia de um exercício custom homônimo', async () => {
    await repo.save(
      catalogo({ id: 'custom-137', isCustom: true, mediaOnline: URL_USUARIO, mediaLocal: ARQUIVO_USUARIO })
    );

    await repo.upsertCatalogExercise(
      catalogo({ id: 'cat-137-a', mediaOnline: URL_CATALOGO, mediaLocal: CHAVE_CATALOGO }),
      [],
      []
    );

    expect(await midia('custom-137')).toMatchObject({
      media_online: URL_USUARIO,
      media_local: ARQUIVO_USUARIO,
    });
  });

  it('preencher a mídia do catálogo não marca a linha como dirty', async () => {
    await repo.upsertCatalogExercise(catalogo(), [], []);

    await repo.upsertCatalogExercise(
      catalogo({ mediaOnline: URL_CATALOGO, mediaLocal: CHAVE_CATALOGO }),
      [],
      []
    );

    expect((await midia('cat-137-a'))?.dirty).toBe(0);
  });
});
