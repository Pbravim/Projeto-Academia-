import { beforeEach, describe, expect, it } from 'vitest';

import { TreinoExercicio, type TreinoExercicioPrimitives } from '../../domain/treinos/entities/TreinoExercicio';
import { parseTreinoJson } from '../../domain/treinos/treino-json/parseTreinoJson';
import { buildTreinoJson } from '../../domain/treinos/treino-json/serializeTreinoJson';
import { TREINO_JSON_SCHEMA } from '../../domain/treinos/treino-json/TreinoJsonSchema';
import { createTestDatabase } from '../../test/db-setup';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { SQLiteTreinoExercicioRepository } from './SQLiteTreinoExercicioRepository';

let db: SQLiteDatabaseClient;
let repo: SQLiteTreinoExercicioRepository;
const AGORA = '2026-12-30T10:00:00.000Z';

beforeEach(async () => {
  db = createTestDatabase();
  repo = new SQLiteTreinoExercicioRepository(db);
  await db.run(`INSERT INTO treinos (id, name, objetivo, created_at, updated_at) VALUES ('tr1', 'Treino', NULL, '${AGORA}', '${AGORA}')`);
  await db.run(
    `INSERT INTO exercises (id, name, normalized_name, group_muscle, category, equipment, load_unit, is_custom, created_at, updated_at)
     VALUES ('ex1', 'Supino', 'supino', 'Peito', 'Composto', NULL, 'kg', 0, '${AGORA}', '${AGORA}')`,
  );
});

const daFicha = (over: Partial<TreinoExercicioPrimitives> = {}): TreinoExercicioPrimitives => ({
  id: 'te1', treinoId: 'tr1', exercicioId: 'ex1', ordem: 0, seriesRecomendadas: 3, execucoesRecomendadas: 8, cargaPadrao: null,
  tempoDescansoSegundos: null, metodo: 'normal', grupoId: null,
  duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null, intensidadeRecomendada: null, ...over,
});
const lido = async () => (await repo.findById('te1'))!.toPrimitives();

describe('faixa de repetições e esforço alvo no banco do aparelho', () => {
  it('exercício sem faixa volta sem os campos novos', async () => {
    await repo.save(TreinoExercicio.restore(daFicha()));
    expect(await lido()).toEqual(daFicha());
  });

  it('salvar guarda o teto e o esforço, e a lista do treino os devolve', async () => {
    await repo.save(TreinoExercicio.restore(daFicha({ execucoesMaximas: 12, rirAlvo: 0 })));
    expect(await lido()).toEqual(daFicha({ execucoesMaximas: 12, rirAlvo: 0 }));
    expect((await repo.listByTreinoId('tr1'))[0].toPrimitives()).toMatchObject({ execucoesMaximas: 12, rirAlvo: 0 });
  });

  it('updateFaixa altera, limpa e marca a linha para o backup', async () => {
    await repo.save(TreinoExercicio.restore(daFicha()));
    await db.run("UPDATE treino_exercicios SET dirty = 0 WHERE id = 'te1'");

    await repo.updateFaixa('te1', 12, 2);
    expect(await lido()).toMatchObject({ execucoesRecomendadas: 8, execucoesMaximas: 12, rirAlvo: 2 });
    expect(await db.getFirst<{ dirty: number }>("SELECT dirty FROM treino_exercicios WHERE id = 'te1'")).toEqual({ dirty: 1 });

    await repo.updateFaixa('te1', null, null);
    expect(await lido()).toEqual(daFicha());
  });

  it('mexer nas outras recomendações não apaga a faixa', async () => {
    await repo.save(TreinoExercicio.restore(daFicha({ execucoesMaximas: 12, rirAlvo: 1 })));
    await repo.updateRecomendacoes('te1', 4, 6, 20, 90);
    expect(await lido()).toMatchObject({ seriesRecomendadas: 4, execucoesRecomendadas: 6, execucoesMaximas: 12, rirAlvo: 1 });
  });
});

describe('faixa de repetições e esforço alvo no arquivo de treino', () => {
  const treino = { id: 'tr1', name: 'Treino', objetivo: null, createdAt: AGORA, updatedAt: AGORA };
  const exercise = { name: 'Supino', equipment: null } as never;
  const arquivo = (item: Record<string, unknown>) => JSON.stringify({ schema: TREINO_JSON_SCHEMA, nome: 'Treino', exercicios: [{ nome: 'Supino', ...item }] });

  it('exporta os campos só quando existem', () => {
    const [comFaixa] = buildTreinoJson(treino, [{ te: daFicha({ execucoesMaximas: 12, rirAlvo: 2 }), exercise }]).exercicios;
    expect(comFaixa).toMatchObject({ repsAlvo: 8, repsMax: 12, rirAlvo: 2 });
    const [semFaixa] = buildTreinoJson(treino, [{ te: daFicha(), exercise }]).exercicios;
    expect(semFaixa).not.toHaveProperty('repsMax');
    expect(semFaixa).not.toHaveProperty('rirAlvo');
  });

  it('importa arquivo novo e continua importando arquivo antigo', () => {
    const novo = parseTreinoJson(arquivo({ repsAlvo: 8, repsMax: 12, rirAlvo: 0 }));
    expect(novo.ok && novo.treino.exercicios[0]).toMatchObject({ repsAlvo: 8, repsMax: 12, rirAlvo: 0 });
    const antigo = parseTreinoJson(arquivo({ repsAlvo: 8 }));
    expect(antigo.ok && antigo.treino.exercicios[0]).not.toHaveProperty('repsMax');
  });

  it.each([
    ['esforço acima de 5', { repsAlvo: 8, rirAlvo: 6 }],
    ['esforço negativo', { repsAlvo: 8, rirAlvo: -1 }],
    ['teto abaixo do piso', { repsAlvo: 8, repsMax: 6 }],
    ['teto fracionado', { repsAlvo: 8, repsMax: 10.5 }],
  ])('recusa %s', (_nome, item) => {
    expect(parseTreinoJson(arquivo(item)).ok).toBe(false);
  });
});
