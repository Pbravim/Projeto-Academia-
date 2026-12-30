import type { TreinoExercicioSyncRow } from '@academia/contracts';
import { beforeEach, describe, expect, it } from 'vitest';

import { TreinoExercicio } from '../../domain/treinos/entities/TreinoExercicio';
import { createTestDatabase } from '../../test/db-setup';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { SQLiteTreinoExercicioRepository } from './SQLiteTreinoExercicioRepository';

let db: SQLiteDatabaseClient;
let repo: SQLiteTreinoExercicioRepository;
const AGORA = '2026-12-30T10:00:00.000Z';
const DEPOIS = '2026-12-30T11:00:00.000Z';

beforeEach(async () => {
  db = createTestDatabase();
  repo = new SQLiteTreinoExercicioRepository(db);
  await db.run(`INSERT INTO treinos (id, name, objetivo, created_at, updated_at) VALUES ('tr1', 'Treino', NULL, '${AGORA}', '${AGORA}')`);
  await db.run(
    `INSERT INTO exercises (id, name, normalized_name, group_muscle, category, equipment, load_unit, is_custom, created_at, updated_at)
     VALUES ('ex1', 'Supino', 'supino', 'Peito', 'Composto', NULL, 'kg', 0, '${AGORA}', '${AGORA}')`,
  );
});

const salvar = (faixa: { execucoesMaximas?: number; rirAlvo?: number } = {}) =>
  repo.save(TreinoExercicio.restore({
    id: 'te1', treinoId: 'tr1', exercicioId: 'ex1', ordem: 0, seriesRecomendadas: 3, execucoesRecomendadas: 8, cargaPadrao: null,
    tempoDescansoSegundos: null, metodo: 'normal', grupoId: null,
    duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null, intensidadeRecomendada: null, ...faixa,
  }));

const doServidor = (over: Partial<TreinoExercicioSyncRow> = {}): TreinoExercicioSyncRow => ({
  id: 'te1', treinoId: 'tr1', exercicioId: 'ex1', ordem: 0, seriesRecomendadas: 3, execucoesRecomendadas: 8, cargaPadrao: null,
  tempoDescansoSegundos: null, metodo: 'normal', grupoId: null,
  duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null, intensidadeRecomendada: null,
  updatedAt: DEPOIS, deletedAt: null, ...over,
});

const guardado = () =>
  db.getFirst<{ execucoes_maximas: number | null; rir_alvo: number | null; dirty: number }>(
    "SELECT execucoes_maximas, rir_alvo, dirty FROM treino_exercicios WHERE id = 'te1'",
  );

describe('faixa de repetições no backup da ficha', () => {
  it('o que sobe leva o teto e o esforço', async () => {
    await salvar({ execucoesMaximas: 12, rirAlvo: 2 });
    expect((await repo.getDirty())[0]).toMatchObject({ id: 'te1', execucoesMaximas: 12, rirAlvo: 2 });
  });

  it('sem faixa, sobe vazio de forma explícita, para limpar o que a conta guarda', async () => {
    await salvar();
    expect((await repo.getDirty())[0]).toMatchObject({ execucoesMaximas: null, rirAlvo: null });
  });

  it('o que desce da conta grava a faixa', async () => {
    await repo.applyServerRows([doServidor({ execucoesMaximas: 10, rirAlvo: 0 })]);
    expect(await guardado()).toEqual({ execucoes_maximas: 10, rir_alvo: 0, dirty: 0 });
  });

  it('a conta mandando vazio apaga a faixa do aparelho', async () => {
    await salvar({ execucoesMaximas: 12, rirAlvo: 2 });
    await db.run("UPDATE treino_exercicios SET dirty = 0 WHERE id = 'te1'");
    await repo.applyServerRows([doServidor({ execucoesMaximas: null, rirAlvo: null })]);
    expect(await guardado()).toEqual({ execucoes_maximas: null, rir_alvo: null, dirty: 0 });
  });

  it('servidor antigo, que não manda os campos, não apaga a faixa do aparelho', async () => {
    await salvar({ execucoesMaximas: 12, rirAlvo: 2 });
    await db.run("UPDATE treino_exercicios SET dirty = 0 WHERE id = 'te1'");
    await repo.applyServerRows([doServidor()]);
    expect(await guardado()).toEqual({ execucoes_maximas: 12, rir_alvo: 2, dirty: 0 });
  });

  it('edição local mais nova e ainda não enviada não é sobrescrita', async () => {
    await salvar({ execucoesMaximas: 12, rirAlvo: 2 });
    await db.run("UPDATE treino_exercicios SET updated_at = '2026-12-30T12:00:00.000Z' WHERE id = 'te1'");
    await repo.applyServerRows([doServidor({ execucoesMaximas: 10, rirAlvo: 0 })]);
    expect(await guardado()).toEqual({ execucoes_maximas: 12, rir_alvo: 2, dirty: 1 });
  });
});
