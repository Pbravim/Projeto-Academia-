/// <reference types="vite/client" />
import { beforeEach, describe, expect, it } from 'vitest';

import { UpdateExerciseUseCase } from '../../application/exercises/use-cases/UpdateExerciseUseCase';
import { normalizeText } from '../../shared/utils/normalizeText';
import { createTestDatabase } from '../../test/db-setup';
import { exerciseNameLabel } from '../../ui/exercises/exerciseNameLabel';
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
const linha = (id: string) => db.getFirst<{ name: string; is_custom: number; deleted_at: string | null; name_variations: string | null; dirty: number }>(
  'SELECT name, is_custom, deleted_at, name_variations, dirty FROM exercises WHERE id = ?', [id],
);
const sinonimos = async (id: string) => JSON.parse((await linha(id))?.name_variations ?? '[]') as string[];
/** O que a tela de edição grava quando o usuário muda o nome de um exercício do catálogo. */
const usuarioRenomeia = (id: string, nome: string) => db.run(
  'UPDATE exercises SET name = ?, normalized_name = ?, updated_at = ?, dirty = 1 WHERE id = ?', [nome, normalizeText(nome), T, id],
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

  it('personalizado ativo com o nome novo ganha "(2)"; o do catálogo fica com o nome', async () => {
    await criarPersonalizado('meu-mesa', 'Mesa Flexora');

    await atualizar();
    await atualizar(); // repetir a carga não acumula sufixo nem sinônimo

    expect(await linha('meu-mesa')).toMatchObject({ name: 'Mesa Flexora (2)', is_custom: 1, deleted_at: null, dirty: 1 });
    expect((await linha('seed-ex-038'))?.name).toBe('Mesa Flexora');
    expect((await sinonimos('seed-ex-038')).filter((n) => n === 'Mesa Flexora')).toHaveLength(0);
    expect(await sinonimos('seed-ex-038')).toContain('Leg Curl');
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

  it('personalizado ativo com o nome de um exercício novo: os dois existem, e as alternativas são do catálogo', async () => {
    await criarPersonalizado('meu-leg', 'Leg Press Horizontal');

    await atualizar();

    expect(await linha('meu-leg')).toMatchObject({ name: 'Leg Press Horizontal (2)', is_custom: 1, dirty: 1 });
    expect(await linha('seed-ex-412')).toMatchObject({ name: 'Leg Press Horizontal', is_custom: 0 });
    expect(await sinonimos('seed-ex-412')).not.toContain('Leg Press Horizontal');
    expect(exerciseNameLabel('Leg Press Horizontal (catálogo)')).toBe('Leg Press Horizontal (catálogo)');
    expect((await repo.listEquivalentAlternativas('seed-ex-412')).length).toBeGreaterThan(0);
    expect(await repo.listEquivalentAlternativas('meu-leg')).toEqual([]);
  });

  it('"(catálogo)" também ocupado: não atrapalha, o do catálogo fica com o nome e a carga não falha', async () => {
    await criarPersonalizado('meu-leg', 'Leg Press Horizontal');
    await criarPersonalizado('meu-leg-2', 'Leg Press Horizontal (catalogo)');

    await atualizar();

    expect((await linha('seed-ex-412'))?.name).toBe('Leg Press Horizontal');
    expect((await linha('meu-leg-2'))?.name).toBe('Leg Press Horizontal (catalogo)');

    await repo.delete('meu-leg');
    expect((await linha('seed-ex-412'))?.name).toBe('Leg Press Horizontal');
  });
});

describe('exercício do catálogo que o usuário editou ou excluiu, passando pela recarga', () => {
  it('renomeado para o nome de um NOVO e depois excluído: a carga não aborta e o novo entra', async () => {
    await usuarioRenomeia('seed-ex-292', 'Leg Press Horizontal');
    await repo.delete('seed-ex-292');

    await atualizar();

    expect(await linha('seed-ex-412')).toMatchObject({ name: 'Leg Press Horizontal', is_custom: 0, deleted_at: null });
    expect((await linha('seed-ex-292'))?.deleted_at).not.toBeNull();
  });

  it('renomeado para o nome de um NOVO e ativo: volta ao nome do catálogo e o novo entra com o próprio ID', async () => {
    const original = (await linha('seed-ex-292'))?.name;
    await usuarioRenomeia('seed-ex-292', 'Leg Press Horizontal');

    await atualizar();

    expect((await linha('seed-ex-292'))?.name).toBe(original);
    expect((await linha('seed-ex-412'))?.name).toBe('Leg Press Horizontal');
  });

  it('renomeado para o nome novo de OUTRO: os dois terminam com o nome do catálogo', async () => {
    const original = (await linha('seed-ex-039'))?.name;
    await usuarioRenomeia('seed-ex-039', 'Mesa Flexora');
    // E uma cadeia: um terceiro ficou com o nome do segundo.
    await usuarioRenomeia('seed-ex-292', original ?? '');

    await atualizar();

    expect((await linha('seed-ex-038'))?.name).toBe('Mesa Flexora');
    expect((await linha('seed-ex-039'))?.name).toBe(original);
    expect((await linha('seed-ex-292'))?.name).not.toMatch(/Flexora|\(/);
  });

  it('excluído pelo usuário continua excluído depois da recarga', async () => {
    await repo.delete('seed-ex-038');

    await atualizar();

    expect((await linha('seed-ex-038'))?.deleted_at).not.toBeNull();
  });

  it('comportamento atual: o nome que o usuário deu a um exercício do catálogo é trocado pelo do catálogo', async () => {
    const original = (await linha('seed-ex-292'))?.name;
    await usuarioRenomeia('seed-ex-292', 'Do Meu Jeito');

    await atualizar();

    expect((await linha('seed-ex-292'))?.name).toBe(original);
  });
});

describe('o nome volta ao exercício do catálogo quando o usuário larga o dele', () => {
  const soONomeVoltou = async () => {
    expect((await linha('seed-ex-038'))?.name).toBe('Mesa Flexora');
    expect(await sinonimos('seed-ex-038')).not.toContain('Mesa Flexora');
    expect(await sinonimos('seed-ex-038')).toContain('Leg Curl');
    expect((await repo.findByNormalizedName('mesa flexora'))?.toPrimitives().id).toBe('seed-ex-038');
  };
  const renomear = (id: string, name: string) => new UpdateExerciseUseCase({ exerciseRepository: repo, now: () => new Date() })
    .execute({ id, name, groupMuscles: ['Posterior'], category: 'Isolado' });

  // Instalação antiga: até a #277, a carga deixava o nome com o personalizado e gravava o do catálogo assim.
  beforeEach(async () => {
    await atualizar();
    await db.run(
      'UPDATE exercises SET name = ?, normalized_name = ?, name_variations = ? WHERE id = ?',
      ['Mesa Flexora (catálogo)', 'mesa flexora (catalogo)', JSON.stringify([...await sinonimos('seed-ex-038'), 'Mesa Flexora']), 'seed-ex-038'],
    );
    await criarPersonalizado('meu-mesa', 'Mesa Flexora');
    expect((await linha('seed-ex-038'))?.name).toBe('Mesa Flexora (catálogo)');
  });

  it('ao excluir o personalizado; o nome fica livre até para ser editado à mão', async () => {
    await repo.delete('meu-mesa');

    await soONomeVoltou();
    await renomear('seed-ex-038', 'Mesa Nova');
    await renomear('seed-ex-038', 'Mesa Flexora');
    expect((await linha('seed-ex-038'))?.name).toBe('Mesa Flexora');
  });

  it('ao renomear o personalizado', async () => {
    await renomear('meu-mesa', 'Minha Mesa');

    await soONomeVoltou();
    expect((await linha('meu-mesa'))?.name).toBe('Minha Mesa');
  });

  it('editar o personalizado sem mudar o nome não mexe no do catálogo', async () => {
    await renomear('meu-mesa', 'Mesa Flexora');

    expect((await linha('seed-ex-038'))?.name).toBe('Mesa Flexora (catálogo)');
  });

  it.each([
    ['exclusão', { deletedAt: '2099-01-01T00:00:00.000Z' }],
    ['renomeação', { name: 'Minha Mesa', normalizedName: 'minha mesa' }],
  ])('quando a %s veio de outro aparelho', async (_nome, mudanca) => {
    await repo.applyServerRows([{
      id: 'meu-mesa', name: 'Mesa Flexora', normalizedName: 'mesa flexora', groupMuscle: 'Posterior', category: 'Isolado',
      equipment: null, loadUnit: 'kg', isCustom: true, mediaOnline: null, mediaLocal: null, musculoAlvo: null,
      movementPattern: null, stabilizers: null, executionType: null, nameVariations: null, primaryEquipment: null,
      secondaryEquipment: null, catalogVersion: 0, trackingType: null, createdAt: T, updatedAt: '2099-01-01T00:00:00.000Z',
      deletedAt: null, ...mudanca,
    }]);

    await soONomeVoltou();
  });
});

describe('exercício que só existe nas migrations e tem o nome de um dos seeds (007 e 045)', () => {
  const flexao = () => {
    const e = seedsAtuais.flatMap((s) => s.exercises).find((x) => x.id === 'seed-ex-045');
    if (!e) throw new Error('seed-ex-045 sumiu dos seeds');
    return {
      id: e.id, name: e.name, normalizedName: normalizeText(e.name), groupMuscle: 'Peito', category: 'Composto',
      equipment: null, loadUnit: 'kg', isCustom: false, mediaOnline: null, mediaLocal: null, musculoAlvo: null,
      movementPattern: null, stabilizers: null, executionType: null, nameVariations: null, primaryEquipment: null,
      secondaryEquipment: null, catalogVersion: 99, trackingType: null, createdAt: T, updatedAt: T, deletedAt: null,
    };
  };

  it('os dois viram um só, o do catálogo, com o nome e o GIF, com ele vindo do servidor antes ou depois da carga', async () => {
    for (const passo of [() => repo.applyServerRows([flexao()]), atualizar, atualizar, () => repo.applyServerRows([flexao()])]) {
      await passo();
      expect(await repo.findById('seed-ex-007')).toBeNull();
      expect((await linha('seed-ex-045'))?.name).toBe('Flexao de Braco');
    }
    expect((await repo.findById('seed-ex-045'))?.toPrimitives().mediaLocal).toBeTruthy();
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

  const mesa = () => ({ ...doServidor(99), name: 'Mesa Flexora', normalizedName: 'mesa flexora', nameVariations: '["Leg Curl"]', updatedAt: '2099-01-01T00:00:00.000Z' });

  it('linha de catálogo com o nome de um personalizado: quem muda é o personalizado, uma vez só, antes e depois da carga', async () => {
    await criarPersonalizado('meu-mesa', 'Mesa Flexora');

    for (const passo of [() => repo.applyServerRows([mesa()]), atualizar, () => repo.applyServerRows([mesa()])]) {
      await passo();
      expect(await linha('meu-mesa')).toMatchObject({ name: 'Mesa Flexora (2)', dirty: 1 });
      expect((await linha('seed-ex-038'))?.name).toBe('Mesa Flexora');
      expect(await sinonimos('seed-ex-038')).toEqual(expect.arrayContaining(['Leg Curl']));
    }
  });

  it('linha de catálogo com o nome de um personalizado EXCLUÍDO fica com o nome, sem marcar o excluído para envio', async () => {
    await criarPersonalizado('velho-1', 'Mesa Flexora', T);

    await repo.applyServerRows([mesa()]);

    expect((await linha('seed-ex-038'))?.name).toBe('Mesa Flexora');
    expect(await linha('velho-1')).toMatchObject({ deleted_at: T, dirty: 0 });
  });

  it('catálogo reenviado pelo servidor não apaga a mídia que o aparelho tem', async () => {
    const midia = () => db.getFirst<{ media_local: string | null }>(`SELECT media_local FROM exercises WHERE id = 'seed-ex-038'`);
    const antes = await midia();
    expect(antes?.media_local).toBeTruthy();
    await db.run(`UPDATE exercises SET dirty = 0 WHERE id = 'seed-ex-038'`); // como fica depois de trocar de conta

    await repo.applyServerRows([mesa()]);

    expect((await linha('seed-ex-038'))?.name).toBe('Mesa Flexora');
    expect(await midia()).toEqual(antes);
  });
});
