import { beforeEach, describe, expect, it } from 'vitest';

import { SessaoTreino } from '../../../domain/sessoes/entities/SessaoTreino';
import { SqliteDashboardRepository } from '../../../infrastructure/dashboard/SqliteDashboardRepository';
import type { SQLiteDatabaseClient } from '../../../infrastructure/persistence/sqlite/SQLiteDatabaseClient';
import { SQLitePlanoSemanalRepository } from '../../../infrastructure/plano/SQLitePlanoSemanalRepository';
import { InMemorySessaoTreinoRepository } from '../../../infrastructure/sessoes/InMemorySessaoTreinoRepository';
import { SQLiteSerieRegistradaRepository } from '../../../infrastructure/sessoes/SQLiteSerieRegistradaRepository';
import { SQLiteSessaoExercicioRepository } from '../../../infrastructure/sessoes/SQLiteSessaoExercicioRepository';
import { SQLiteSessaoTreinoRepository } from '../../../infrastructure/sessoes/SQLiteSessaoTreinoRepository';
import { SQLiteTreinoExercicioRepository } from '../../../infrastructure/treinos/SQLiteTreinoExercicioRepository';
import { SQLiteTreinoRepository } from '../../../infrastructure/treinos/SQLiteTreinoRepository';
import { createTestDatabase } from '../../../test/db-setup';

import { DeleteTreinoUseCase } from './DeleteTreinoUseCase';

/** Excluir o treino mantém o histórico: só some o que estava em andamento, a menos que a pessoa peça para apagar tudo. */

const T = '2026-07-01T10:00:00.000Z';
const TABELAS = ['sessao_treinos', 'sessao_exercicios', 'series_registradas', 'serie_segmentos'] as const;

let db: SQLiteDatabaseClient;
let sessoes: SQLiteSessaoTreinoRepository;
let useCase: DeleteTreinoUseCase;

async function criarSessao(id: string, treinoId: string, status: string, carga = 80) {
  await db.run(
    `INSERT INTO sessao_treinos (id, treino_id, treino_nome_snapshot, data_hora_inicio, status, updated_at, dirty)
     VALUES (?, ?, 'Treino A', ?, ?, ?, 0)`, [id, treinoId, T, status, T],
  );
  await db.run(
    `INSERT INTO sessao_exercicios (id, sessao_treino_id, exercicio_id, ordem, nome_snapshot, grupo_muscular_snapshot, categoria_snapshot, updated_at, dirty)
     VALUES (?, ?, 'ex-1', 1, 'Supino', 'Peito', 'Composto', ?, 0)`, [id, id, T],
  );
  await db.run(
    `INSERT INTO series_registradas (id, sessao_exercicio_id, ordem, carga_kg, repeticoes, updated_at, dirty)
     VALUES (?, ?, 1, ?, 8, ?, 0)`, [id, id, carga, T],
  );
  await db.run(
    `INSERT INTO serie_segmentos (id, serie_id, ordem, carga_kg, repeticoes, created_at, dirty)
     VALUES (?, ?, 2, 40, 6, ?, 0)`, [id, id, T],
  );
}

/** Uma linha por tabela (sessão, exercício, série, segmento): 'viva', 'apagada' ou 'apagada+envia'. */
async function situacao(id: string): Promise<string[]> {
  return Promise.all(TABELAS.map(async (tabela) => {
    const linha = (await db.getFirst<{ deleted_at: string | null; dirty: number }>(
      `SELECT deleted_at, dirty FROM ${tabela} WHERE id = ?`, [id]))!;
    return (linha.deleted_at ? 'apagada' : 'viva') + (linha.dirty ? '+envia' : '');
  }));
}
const todas = (estado: string) => TABELAS.map(() => estado);

beforeEach(async () => {
  db = createTestDatabase();
  for (const id of ['tr-1', 'tr-2']) {
    await db.run('INSERT INTO treinos (id, name, created_at, updated_at, dirty) VALUES (?, ?, ?, ?, 0)', [id, `Nome ${id}`, T, T]);
  }
  await db.run(
    `INSERT INTO exercises (id, name, normalized_name, group_muscle, category, load_unit, is_custom, created_at, updated_at, dirty)
     VALUES ('ex-1', 'Supino', 'supino', 'Peito', 'Composto', 'kg', 1, ?, ?, 0)`, [T, T],
  );
  sessoes = new SQLiteSessaoTreinoRepository(db);
  useCase = new DeleteTreinoUseCase({
    treinoRepository: new SQLiteTreinoRepository(db),
    treinoExercicioRepository: new SQLiteTreinoExercicioRepository(db),
    sessaoTreinoRepository: sessoes,
    sessaoExercicioRepository: new SQLiteSessaoExercicioRepository(db),
    serieRegistradaRepository: new SQLiteSerieRegistradaRepository(db),
    planoSemanalRepository: new SQLitePlanoSemanalRepository(db),
    database: db,
  });
});

describe('DeleteTreinoUseCase: o histórico fica', () => {
  it('por padrão, a sessão finalizada fica inteira e nada dela é enviado de novo', async () => {
    await criarSessao('feita', 'tr-1', 'finalizada');

    await useCase.execute('tr-1');

    expect(await situacao('feita')).toEqual(todas('viva'));
    expect(await new SQLiteTreinoRepository(db).findById('tr-1')).toBeNull();
    expect(await sessoes.getDirty()).toEqual([]);
  });

  it('por padrão, a sessão em andamento do treino é descartada inteira; a de outro treino não', async () => {
    await criarSessao('aberta', 'tr-1', 'em_andamento');
    await criarSessao('de-outro', 'tr-2', 'em_andamento');

    await useCase.execute('tr-1');

    expect(await situacao('aberta')).toEqual(todas('apagada+envia'));
    expect(await situacao('de-outro')).toEqual(todas('viva'));
    expect((await sessoes.getDirty()).map((s) => [s.id, s.deletedAt !== null])).toEqual([['aberta', true]]);
  });

  it('pedindo para apagar o histórico, as finalizadas também saem, com os filhos', async () => {
    await criarSessao('feita', 'tr-1', 'finalizada');
    await criarSessao('de-outro', 'tr-2', 'finalizada');

    await useCase.execute('tr-1', { apagarHistorico: true });

    expect(await situacao('feita')).toEqual(todas('apagada+envia'));
    expect(await situacao('de-outro')).toEqual(todas('viva'));
  });

  it('a Evolução continua mostrando o treino excluído pelo nome, com recordes e gráficos', async () => {
    await criarSessao('feita', 'tr-1', 'finalizada', 100);
    const painel = new SqliteDashboardRepository(db);
    const antes = await painel.getStats();
    const exerciciosAntes = await painel.getEvolucaoExercicios('tr-1');

    await useCase.execute('tr-1');

    expect(await painel.getStats()).toEqual(antes);
    expect(antes.evolucaoPorTreino.map((g) => [g.treinoNome, g.sessoes.length])).toEqual([['Treino A', 1]]);
    expect(antes.recordesPessoais).toHaveLength(1);
    expect(await painel.getEvolucaoExercicios('tr-1')).toEqual(exerciciosAntes);
    expect(exerciciosAntes).toHaveLength(1);
  });

  it('diz se há sessão do treino em andamento, para avisar antes de excluir', async () => {
    await criarSessao('feita', 'tr-1', 'finalizada');
    await criarSessao('aberta', 'tr-2', 'em_andamento');

    expect(await sessoes.temEmAndamentoDoTreino('tr-1')).toBe(false);
    expect(await sessoes.temEmAndamentoDoTreino('tr-2')).toBe(true);
    await useCase.execute('tr-2');
    expect(await sessoes.temEmAndamentoDoTreino('tr-2')).toBe(false);
  });

  it('o repositório em memória separa as sessões pelo mesmo critério', async () => {
    const memoria = new InMemorySessaoTreinoRepository();
    const nova = (id: string) => SessaoTreino.create({ id, treinoId: 'tr-1', treinoNomeSnapshot: 'Treino A', dataHoraInicio: new Date(T) });
    await memoria.save(nova('feita').finalizar(new Date(T)));
    await memoria.save(nova('aberta'));

    await memoria.deleteByTreinoId('tr-1', 'em_andamento');
    expect([await memoria.findById('feita'), await memoria.findById('aberta')].map(Boolean)).toEqual([true, false]);
    await memoria.deleteByTreinoId('tr-1');
    expect(await memoria.findById('feita')).toBeNull();
  });
});
