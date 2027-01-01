import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestDatabase } from '../../test/db-setup';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { SqliteDashboardRepository } from './SqliteDashboardRepository';

/** "Este mês" é o mês do calendário no fuso do aparelho, e não os últimos 30 dias (#309). */

let db: SQLiteDatabaseClient;
let repo: SqliteDashboardRepository;

// Datas montadas pelo construtor local: o cenário vale em qualquer fuso, e o banco guarda ISO-UTC.
const local = (ano: number, mes: number, dia: number, hora = 12, minuto = 0) => new Date(ano, mes - 1, dia, hora, minuto);

async function sessao(id: string, inicio: Date) {
  const iso = inicio.toISOString();
  await db.run(
    `INSERT INTO sessao_treinos (id, treino_id, treino_nome_snapshot, data_hora_inicio, status, updated_at, dirty)
     VALUES (?, NULL, 'Treino livre', ?, 'finalizada', ?, 0)`,
    [id, iso, iso],
  );
}

const esteMes = async () => (await repo.getStats()).sessoesUltimoMes;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(local(2027, 1, 1, 10));
  db = createTestDatabase();
  repo = new SqliteDashboardRepository(db);
});

afterEach(() => { vi.useRealTimers(); });

describe('Perfil > Estatísticas: "Este mês"', () => {
  it('em 1º de janeiro, sessões de dezembro não contam', async () => {
    for (const dia of [3, 8, 12, 15, 19, 22, 28, 30]) await sessao(`dez-${dia}`, local(2026, 12, dia));

    expect(await esteMes()).toBe(0);
  });

  // Limite deste teste: a suíte roda com TZ=UTC (src/test/setup.ts), então local e UTC coincidem
  // aqui e tirar o 'localtime' da consulta NÃO o derruba. O fuso diferente de UTC foi conferido
  // fora da suíte (SQLite em UTC-3), não por este teste.
  it('vira o mês à meia-noite: 31/12 às 23:30 fica em dezembro, 01/01 às 00:00 entra em janeiro', async () => {
    await sessao('reveillon', local(2026, 12, 31, 23, 30));
    await sessao('meia-noite', local(2027, 1, 1, 0, 0));
    await sessao('madrugada', local(2027, 1, 1, 0, 30));

    expect(await esteMes()).toBe(2);
  });

  it('no último dia do mês, conta desde o dia 1, mesmo com mais de 30 dias', async () => {
    vi.setSystemTime(local(2027, 1, 31, 23, 50));
    await sessao('primeiro', local(2027, 1, 1, 0, 10));
    await sessao('ultimo', local(2027, 1, 31, 23, 40));

    expect(await esteMes()).toBe(2);
  });
});
