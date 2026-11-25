import { describe, expect, it } from 'vitest';

import { SetTreinoArquivadoUseCase } from '../../application/treinos/use-cases/SetTreinoArquivadoUseCase';
import { Treino } from '../../domain/treinos/entities/Treino';
import { createTestDatabase, createTestDatabaseAtVersion } from '../../test/db-setup';
import { SqliteDashboardRepository } from '../dashboard/SqliteDashboardRepository';
import { migrations } from '../persistence/sqlite/migrations';
import { SYNC_CURSOR_KEY } from '../sync/SyncEngine';

import { SQLiteTreinoRepository } from './SQLiteTreinoRepository';

const criadoEm = '2026-01-01T10:00:00.000Z';
const arquivadoEm = '2026-01-01T11:00:00.000Z';
const editadoEm = '2026-01-01T12:00:00.000Z';
const treinoRemoto = {
  id: 'treino-1', name: 'Treino A', objetivo: null,
  createdAt: criadoEm, updatedAt: criadoEm, deletedAt: null,
};

describe('Arquivamento de fichas em SQLite', () => {
  it('migra fichas existentes e atualiza elegibilidade do plano e da rotação', async () => {
    const db = createTestDatabaseAtVersion(25);
    await db.run('INSERT INTO treinos (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)',
      ['treino-1', 'Treino A', criadoEm, criadoEm]);
    await db.run(
      `INSERT INTO exercises (id, name, normalized_name, group_muscle, category, load_unit, is_custom, created_at, updated_at)
       VALUES ('ex-archive', 'Supino', 'supino-archive', 'Peito', 'Composto', 'kg', 1, ?, ?)`, [criadoEm, criadoEm],
    );
    await db.run(
      "INSERT INTO treino_exercicios (id, treino_id, exercicio_id, ordem) VALUES ('vinculo-1', 'treino-1', 'ex-archive', 1)",
    );
    await db.exec(migrations[25]);

    const repo = new SQLiteTreinoRepository(db);
    const dashboard = new SqliteDashboardRepository(db);
    expect((await repo.findById('treino-1'))?.toPrimitives().arquivado).toBeFalsy();
    expect(await dashboard.findSugestaoRotacao()).toMatchObject({ id: 'treino-1' });
    expect(await dashboard.findTreinoComUltimaSessao('treino-1')).toMatchObject({ id: 'treino-1' });

    const arquivar = new SetTreinoArquivadoUseCase(repo);
    await arquivar.execute('treino-1', true);
    const repoReaberto = new SQLiteTreinoRepository(db);
    expect((await repoReaberto.list())[0].toPrimitives().arquivado).toBe(true);
    expect((await repoReaberto.getDirty())[0]).toMatchObject({
      arquivado: true, arquivamentoVersao: 0, updatedAt: criadoEm,
    });
    expect(await dashboard.findSugestaoRotacao()).toBeNull();
    expect(await dashboard.findTreinoComUltimaSessao('treino-1')).toBeNull();

    const restaurar = new SetTreinoArquivadoUseCase(repoReaberto);
    await restaurar.execute('treino-1', false);
    expect((await repo.getDirty())[0]).toMatchObject({
      arquivado: false, arquivamentoVersao: 0, updatedAt: criadoEm,
    });
    expect(await dashboard.findTreinoComUltimaSessao('treino-1')).toMatchObject({ id: 'treino-1' });
  });

  it('recupera arquivamento remoto que a versão anterior já ultrapassou no cursor', async () => {
    const db = createTestDatabaseAtVersion(25);
    const cursorAntigo = editadoEm;
    const fichaArquivada = { ...treinoRemoto, arquivado: true, arquivamentoVersao: 1 };
    await db.run('INSERT INTO settings (key, value) VALUES (?, ?), (?, ?)', [
      SYNC_CURSOR_KEY, cursorAntigo, '@sync/account', 'mesma-conta',
    ]);
    await db.run('INSERT INTO treinos (id, name, created_at, updated_at, dirty) VALUES (?, ?, ?, ?, 1)', [
      treinoRemoto.id, 'Edição local pendente', criadoEm, editadoEm,
    ]);

    await db.exec(migrations[25]);

    const cursor = await db.getFirst<{ value: string }>('SELECT value FROM settings WHERE key = ?', [SYNC_CURSOR_KEY]);
    expect(cursor).toBeNull();
    await expect(db.getFirst('SELECT value FROM settings WHERE key = ?', ['@sync/account']))
      .resolves.toEqual({ value: 'mesma-conta' });
    const repo = new SQLiteTreinoRepository(db);
    await repo.applyServerRows([fichaArquivada]);
    expect((await repo.findById(treinoRemoto.id))?.toPrimitives()).toMatchObject({ arquivado: true });
    expect((await repo.getDirty())[0]).toMatchObject({ name: 'Edição local pendente' });
  });

  it('preserva o estado em edição local e sincronização antiga e recebe restauração explícita', async () => {
    const repo = new SQLiteTreinoRepository(createTestDatabase());
    await repo.applyServerRows([{ ...treinoRemoto, arquivado: true, arquivamentoVersao: 1 }]);
    await repo.applyServerRows([{ ...treinoRemoto, name: 'Renomeado', updatedAt: arquivadoEm }]);
    expect((await repo.findById('treino-1'))?.toPrimitives()).toMatchObject({ name: 'Renomeado', arquivado: true });

    await repo.save(Treino.create({
      id: treinoRemoto.id, name: 'Edição local', createdAt: new Date(criadoEm), updatedAt: new Date(editadoEm),
    }));
    await repo.applyServerRows([{ ...treinoRemoto, arquivado: false, arquivamentoVersao: 0 }]);
    expect((await repo.findById('treino-1'))?.toPrimitives().arquivado).toBe(true);
    const [edicao] = await repo.getDirty();
    expect(edicao.name).toBe('Edição local');
    expect(edicao).not.toHaveProperty('arquivado');

    await repo.applyServerRows([{ ...treinoRemoto, arquivado: false, arquivamentoVersao: 2, updatedAt: editadoEm }]);
    expect((await repo.findById('treino-1'))?.toPrimitives().arquivado).toBeFalsy();
    expect(await repo.getDirty()).toEqual([]);
  });

  it('mantém o envio pendente até confirmar a tentativa enviada', async () => {
    const repo = new SQLiteTreinoRepository(createTestDatabase());
    await repo.applyServerRows([treinoRemoto]);
    expect(await repo.setArquivado(treinoRemoto.id, true)).toBe(true);
    expect(await repo.setArquivado(treinoRemoto.id, true)).toBe(true);
    expect(await repo.setArquivado('desaparecido', true)).toBe(false);
    const enviados = await repo.getDirty();
    expect(enviados[0]).toMatchObject({
      arquivado: true, arquivamentoVersao: 0, arquivamentoOrigem: expect.any(String),
      arquivamentoNumero: 1, updatedAt: criadoEm,
    });

    await repo.applyServerRows([{
      ...treinoRemoto, updatedAt: editadoEm, arquivado: false, arquivamentoVersao: 0,
    }]);
    expect((await repo.getDirty())[0]).toMatchObject({ arquivado: true });
    await repo.applyServerRows([{
      ...treinoRemoto, updatedAt: editadoEm, arquivado: true, arquivamentoVersao: 1,
    }], enviados);
    expect(await repo.getDirty()).toEqual([]);
  });

  it('preserva alteração feita enquanto o push espera resposta e usa a nova versão no próximo envio', async () => {
    const repo = new SQLiteTreinoRepository(createTestDatabase());
    await repo.applyServerRows([treinoRemoto]);
    await repo.setArquivado(treinoRemoto.id, true);
    const enviados = await repo.getDirty();
    await repo.setArquivado(treinoRemoto.id, false);
    expect((await repo.getDirty())[0]).toMatchObject({
      arquivado: false, arquivamentoVersao: 0, arquivamentoNumero: 2, arquivamentoOrigem: enviados[0].arquivamentoOrigem,
    });

    await repo.applyServerRows([{ ...treinoRemoto, arquivado: true, arquivamentoVersao: 1 }], enviados);
    expect((await repo.findById(treinoRemoto.id))?.toPrimitives().arquivado).toBeFalsy();
    const restauracao = await repo.getDirty();
    expect(restauracao[0]).toMatchObject({ arquivado: false, arquivamentoVersao: 1, arquivamentoNumero: 2 });

    await repo.applyServerRows([{ ...treinoRemoto, arquivado: false, arquivamentoVersao: 2 }], restauracao);
    expect(await repo.getDirty()).toEqual([]);
  });

  it('ignora recibo de outra origem para um comando pendente com o mesmo número', async () => {
    const repo = new SQLiteTreinoRepository(createTestDatabase());
    await repo.applyServerRows([treinoRemoto]);
    await repo.setArquivado(treinoRemoto.id, true);
    const [pendente] = await repo.getDirty();

    await repo.applyServerRows(
      [{ ...treinoRemoto, arquivado: false, arquivamentoVersao: 1 }],
      [{ ...pendente, arquivamentoOrigem: 'origem-anterior' }],
    );

    expect((await repo.getDirty())[0]).toMatchObject({ arquivado: true, arquivamentoOrigem: pendente.arquivamentoOrigem });
  });

  it('aplica arquivamento remoto mesmo enquanto uma edição local mais recente está pendente', async () => {
    const repo = new SQLiteTreinoRepository(createTestDatabase());
    await repo.applyServerRows([treinoRemoto]);
    await repo.save(Treino.create({
      id: treinoRemoto.id, name: 'Edição local', createdAt: new Date(criadoEm), updatedAt: new Date(editadoEm),
    }));
    await repo.applyServerRows([{ ...treinoRemoto, arquivado: true, arquivamentoVersao: 1 }]);

    expect((await repo.findById(treinoRemoto.id))?.toPrimitives()).toMatchObject({
      name: 'Edição local', arquivado: true, updatedAt: editadoEm,
    });
    expect((await repo.getDirty())[0]).not.toHaveProperty('arquivado');
  });
});
