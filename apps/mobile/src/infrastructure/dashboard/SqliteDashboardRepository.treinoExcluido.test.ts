import { beforeEach, describe, expect, it } from 'vitest';

import { createTestDatabase } from '../../test/db-setup';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { SqliteDashboardRepository } from './SqliteDashboardRepository';

/** O histórico de um treino excluído continua na Evolução, inclusive quando outro treino nasce com o mesmo nome. */

const T = '2026-07-01T10:00:00.000Z';

let db: SQLiteDatabaseClient;
let painel: SqliteDashboardRepository;

async function criarTreino(id: string, excluido: boolean) {
  await db.run('INSERT INTO treinos (id, name, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?)',
    [id, excluido ? 'Treino A' : `Treino ${id}`, T, T, excluido ? T : null]);
}

async function criarSessao(id: string, treinoId: string | null, nome: string, dia: number) {
  const inicio = `2026-07-${String(dia).padStart(2, '0')}T10:00:00.000Z`;
  await db.run(
    `INSERT INTO sessao_treinos (id, treino_id, treino_nome_snapshot, data_hora_inicio, status, updated_at, dirty)
     VALUES (?, ?, ?, ?, 'finalizada', ?, 0)`, [id, treinoId, nome, inicio, T],
  );
  await db.run(
    `INSERT INTO sessao_exercicios (id, sessao_treino_id, exercicio_id, ordem, nome_snapshot, grupo_muscular_snapshot, categoria_snapshot, updated_at, dirty)
     VALUES (?, ?, 'ex-1', 1, 'Supino', 'Peito', 'Composto', ?, 0)`, [id, id, T],
  );
  await db.run(
    `INSERT INTO series_registradas (id, sessao_exercicio_id, ordem, carga_kg, repeticoes, updated_at, dirty)
     VALUES (?, ?, 1, 80, 8, ?, 0)`, [id, id, T],
  );
}

const sessoesDoExercicio = async (treinoId: string) =>
  (await painel.getEvolucaoExercicios(treinoId)).flatMap((e) => e.sessoes.map((s) => s.sessaoId));

beforeEach(() => {
  db = createTestDatabase();
  painel = new SqliteDashboardRepository(db);
});

describe('SqliteDashboardRepository: treino excluído', () => {
  it('recriado com o mesmo nome, a evolução por exercício mostra as sessões do cartão, as antigas também', async () => {
    await criarTreino('velho', true);
    await criarTreino('novo', false);
    await criarTreino('outro', false);
    await criarSessao('s-velho', 'velho', 'Treino A', 1);
    await criarSessao('s-novo', 'novo', 'Treino A', 5);
    await criarSessao('s-outro', 'outro', 'Treino B', 6);
    await criarSessao('s-livre', null, 'Treino A', 7);

    const cartao = (await painel.getStats()).evolucaoPorTreino.find((g) => g.treinoNome === 'Treino A')!;

    expect(cartao.sessoes.map((s) => s.id)).toEqual(['s-novo', 's-velho']);
    expect(await sessoesDoExercicio(cartao.treinoId!)).toEqual(['s-novo', 's-velho']);
  });

  it('treino renomeado continua com todas as sessões na evolução por exercício', async () => {
    await criarTreino('tr', false);
    await criarSessao('s-antes', 'tr', 'Nome antigo', 1);
    await criarSessao('s-depois', 'tr', 'Nome novo', 5);

    expect(await sessoesDoExercicio('tr')).toEqual(['s-depois', 's-antes']);
  });

  it('as sessões além das dez do gráfico também vêm, para poderem ser excluídas uma a uma', async () => {
    await criarTreino('tr', true);
    for (let dia = 1; dia <= 12; dia++) await criarSessao(`s-${dia}`, 'tr', 'Treino A', dia);

    const [cartao] = (await painel.getStats()).evolucaoPorTreino;

    expect(cartao!.sessoes).toHaveLength(10);
    expect(cartao!.sessoesAnteriores?.map((s) => s.id)).toEqual(['s-2', 's-1']);
  });
});
