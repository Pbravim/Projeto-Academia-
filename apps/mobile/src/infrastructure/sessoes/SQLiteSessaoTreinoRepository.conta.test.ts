import { beforeEach, describe, expect, it } from 'vitest';

import { SessaoTreino } from '../../domain/sessoes/entities/SessaoTreino';
import { createTestDatabase } from '../../test/db-setup';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { SQLiteSessaoTreinoRepository } from './SQLiteSessaoTreinoRepository';

let db: SQLiteDatabaseClient;
let repo: SQLiteSessaoTreinoRepository;

beforeEach(() => {
  db = createTestDatabase();
  repo = new SQLiteSessaoTreinoRepository(db);
});

const sessao = (id: string, inicio: string, status: 'em_andamento' | 'finalizada' = 'em_andamento') => SessaoTreino.restore({
  id, treinoId: 'tr1', treinoNomeSnapshot: 'Treino A', dataHoraInicio: inicio,
  dataHoraFim: status === 'finalizada' ? inicio : null, status,
});
const doServidor = (over: object) => ({
  id: 's1', treinoId: null, treinoNomeSnapshot: 'Treino A', dataHoraInicio: '2026-01-01T10:00:00.000Z',
  dataHoraFim: '2026-01-01T11:00:00.000Z', status: 'finalizada', arquivado: false,
  createdAt: '2026-01-01T10:00:00.000Z', updatedAt: '2030-01-01T00:00:00.000Z', deletedAt: null, ...over,
}) as never;
const fichaDe = async (id: string) => (await db.getFirst<{ treino_id: string | null }>('SELECT treino_id FROM sessao_treinos WHERE id = ?', [id]))?.treino_id;

describe('SQLiteSessaoTreinoRepository — sessões e a conta', () => {
  it('o servidor devolver a sessão sem ficha não apaga a ligação local com a ficha', async () => {
    await repo.save(sessao('s1', '2026-01-01T10:00:00.000Z', 'finalizada'));
    await db.run('UPDATE sessao_treinos SET dirty = 0');
    await repo.applyServerRows([doServidor({})]);
    expect(await fichaDe('s1')).toBe('tr1');
  });

  it('quando o servidor conhece a ficha, a ligação que ele manda vale', async () => {
    await repo.save(sessao('s1', '2026-01-01T10:00:00.000Z', 'finalizada'));
    await db.run('UPDATE sessao_treinos SET dirty = 0');
    await repo.applyServerRows([doServidor({ treinoId: 'tr2' })]);
    expect(await fichaDe('s1')).toBe('tr2');
  });

  it('com duas sessões em andamento, a ativa é sempre a mais recente', async () => {
    await repo.save(sessao('antiga', '2026-01-01T10:00:00.000Z'));
    await repo.save(sessao('recente', '2026-01-02T10:00:00.000Z'));
    expect((await repo.findAtiva())?.toPrimitives().id).toBe('recente');
    await db.run("UPDATE sessao_treinos SET status = 'finalizada' WHERE id = 'recente'");
    expect((await repo.findAtiva())?.toPrimitives().id).toBe('antiga');
  });
});
