import type { SessaoExercicioSyncRow } from '@academia/contracts';
import { beforeEach, describe, expect, it } from 'vitest';

import { createTestDatabase } from '../../test/db-setup';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { SQLiteSessaoExercicioRepository } from './SQLiteSessaoExercicioRepository';

let db: SQLiteDatabaseClient;
let repo: SQLiteSessaoExercicioRepository;
const AGORA = '2026-12-30T10:00:00.000Z';
const DEPOIS = '2026-12-30T11:00:00.000Z';

beforeEach(async () => {
  db = createTestDatabase();
  repo = new SQLiteSessaoExercicioRepository(db);
  await db.run(`INSERT INTO treinos (id, name, created_at, updated_at) VALUES ('tr1', 'Treino A', '${AGORA}', '${AGORA}')`);
  await db.run(
    `INSERT INTO exercises (id, name, normalized_name, group_muscle, category, equipment, load_unit, is_custom, created_at, updated_at)
     VALUES ('ex1', 'Supino', 'supino', 'Peito', 'Composto', NULL, 'kg', 0, '${AGORA}', '${AGORA}')`,
  );
  await db.run(
    `INSERT INTO sessao_treinos (id, treino_id, treino_nome_snapshot, data_hora_inicio, status)
     VALUES ('s1', 'tr1', 'Treino A', '${AGORA}', 'em_andamento')`,
  );
});

const semear = (teto: number | null, rir: number | null, dirty: number) =>
  db.run(
    `INSERT INTO sessao_exercicios (id, sessao_treino_id, exercicio_id, ordem, nome_snapshot, grupo_muscular_snapshot, categoria_snapshot, execucoes_recomendadas, execucoes_maximas, rir_alvo, updated_at, dirty)
     VALUES ('se1', 's1', 'ex1', 0, 'Supino', 'Peito', 'Composto', 8, ?, ?, '${AGORA}', ?)`,
    [teto, rir, dirty],
  );

const doServidor = (over: Partial<SessaoExercicioSyncRow> = {}): SessaoExercicioSyncRow => ({
  id: 'se1', sessaoTreinoId: 's1', exercicioId: 'ex1', ordem: 0, nomeSnapshot: 'Supino',
  grupoMuscularSnapshot: 'Peito', categoriaSnapshot: 'Composto', equipamentoSnapshot: null, musculoAlvoSnapshot: null,
  nomeOriginalSnapshot: null, movementPatternSnapshot: null, realizado: false,
  seriesRecomendadas: 3, execucoesRecomendadas: 8, cargaPadrao: null, tempoDescansoSegundos: null,
  metodo: 'normal', grupoId: null, trackingTypeSnapshot: null,
  duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null, intensidadeRecomendada: null,
  substituidoPorExercicioId: null, substituicaoMotivo: null,
  createdAt: DEPOIS, updatedAt: DEPOIS, deletedAt: null, ...over,
});

const guardado = () =>
  db.getFirst<{ execucoes_maximas: number | null; rir_alvo: number | null; dirty: number }>(
    "SELECT execucoes_maximas, rir_alvo, dirty FROM sessao_exercicios WHERE id = 'se1'",
  );

describe('faixa de repetições no backup da sessão', () => {
  it('o que sobe leva o teto e o esforço copiados da ficha', async () => {
    await semear(12, 2, 1);
    expect((await repo.getDirty())[0]).toMatchObject({ id: 'se1', execucoesMaximas: 12, rirAlvo: 2 });
  });

  it('o que desce da conta grava a faixa', async () => {
    await repo.applyServerRows([doServidor({ execucoesMaximas: 10, rirAlvo: 1 })]);
    expect(await guardado()).toEqual({ execucoes_maximas: 10, rir_alvo: 1, dirty: 0 });
  });

  it('servidor antigo, que não manda os campos, não apaga a faixa do aparelho', async () => {
    await semear(12, 2, 0);
    await repo.applyServerRows([doServidor()]);
    expect(await guardado()).toEqual({ execucoes_maximas: 12, rir_alvo: 2, dirty: 0 });
  });

  it('linha local ainda não enviada e mais nova não é sobrescrita', async () => {
    await semear(12, 2, 1);
    await db.run("UPDATE sessao_exercicios SET updated_at = '2026-12-30T12:00:00.000Z' WHERE id = 'se1'");
    await repo.applyServerRows([doServidor({ execucoesMaximas: 10, rirAlvo: 0 })]);
    expect(await guardado()).toEqual({ execucoes_maximas: 12, rir_alvo: 2, dirty: 1 });
  });
});
