import { beforeEach, describe, expect, it } from 'vitest';

import { MedidaCorporal } from '../../domain/medidas/medidas';
import { createTestDatabase } from '../../test/db-setup';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { SQLiteMedidaCorporalRepository } from './SQLiteMedidaCorporalRepository';

const T1 = '2026-12-01T10:00:00.000Z';
const T2 = '2026-12-30T10:00:00.000Z';
const FUTURO = '2099-01-01T00:00:00.000Z';
let db: SQLiteDatabaseClient;
let repo: SQLiteMedidaCorporalRepository;

const medida = (id: string, data: string, valores = { 'circ.cintura': 82 } as Record<string, number>) =>
  MedidaCorporal.create({ id, dataRegistro: new Date(data), valores });
const doServidor = (over = {}) => ({
  id: 'm1', dataRegistro: T1, valores: { 'circ.cintura': 80 }, observacao: null, createdAt: T1, updatedAt: T1, deletedAt: null, ...over,
});

beforeEach(() => {
  db = createTestDatabase();
  repo = new SQLiteMedidaCorporalRepository(db);
});

describe('medidas corporais no aparelho', () => {
  it('lista da mais recente para a mais antiga, com os valores guardados', async () => {
    await repo.save(medida('antiga', T1, { 'circ.cintura': 84, 'dobra.coxa': 18.5 }));
    await repo.save(medida('nova', T2));
    const lista = (await repo.list()).map((m) => m.toPrimitives());
    expect(lista.map((m) => m.id)).toEqual(['nova', 'antiga']);
    expect(lista[1].valores).toEqual({ 'circ.cintura': 84, 'dobra.coxa': 18.5 });
  });

  it('salvar de novo com o mesmo id edita', async () => {
    await repo.save(medida('m1', T1));
    await repo.save(medida('m1', T2, { 'circ.quadril': 98 }));
    const lista = (await repo.list()).map((m) => m.toPrimitives());
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ dataRegistro: T2, valores: { 'circ.quadril': 98 } });
  });

  it('apagar some da lista e fica pendente de envio como exclusão', async () => {
    await repo.save(medida('m1', T1));
    await repo.delete('m1');
    expect(await repo.list()).toEqual([]);
    const pendentes = await repo.getDirty();
    expect(pendentes).toHaveLength(1);
    expect(pendentes[0].deletedAt).not.toBeNull();
  });
});

describe('medidas corporais no backup', () => {
  it('o que foi salvo fica pendente até o servidor devolver', async () => {
    await repo.save(medida('m1', T1));
    const [pendente] = await repo.getDirty();
    expect(pendente).toMatchObject({ id: 'm1', dataRegistro: T1, valores: { 'circ.cintura': 82 }, deletedAt: null });

    await repo.applyServerRows([{ ...pendente }]);
    expect(await repo.getDirty()).toEqual([]);
    expect(await repo.list()).toHaveLength(1);
  });

  it('medição vinda de outro aparelho aparece na lista', async () => {
    await repo.applyServerRows([doServidor()]);
    expect((await repo.list())[0].toPrimitives()).toMatchObject({ id: 'm1', valores: { 'circ.cintura': 80 } });
    expect(await repo.getDirty()).toEqual([]);
  });

  it('edição local pendente e mais nova não é sobrescrita pela versão antiga do servidor', async () => {
    await repo.save(medida('m1', T2, { 'circ.cintura': 79 }));
    await repo.applyServerRows([doServidor()]);
    expect((await repo.list())[0].toPrimitives().valores).toEqual({ 'circ.cintura': 79 });
    expect(await repo.getDirty()).toHaveLength(1);
  });

  it('versão mais nova do servidor vence a pendente local', async () => {
    await repo.save(medida('m1', T2, { 'circ.cintura': 79 }));
    await repo.applyServerRows([doServidor({ updatedAt: FUTURO, valores: { 'circ.cintura': 77 } })]);
    expect((await repo.list())[0].toPrimitives().valores).toEqual({ 'circ.cintura': 77 });
    expect(await repo.getDirty()).toEqual([]);
  });

  it('exclusão vinda do servidor tira da lista', async () => {
    await repo.applyServerRows([doServidor()]);
    await repo.applyServerRows([doServidor({ updatedAt: T2, deletedAt: T2 })]);
    expect(await repo.list()).toEqual([]);
  });

  it('chave desconhecida vinda do servidor é ignorada; linha local sem valores não sobe', async () => {
    await repo.applyServerRows([doServidor({ valores: { 'circ.cintura': 80, 'circ.nova_medida': 10 } })]);
    expect((await repo.list())[0].toPrimitives().valores).toEqual({ 'circ.cintura': 80 });

    await db.run("UPDATE medidas_corporais SET valores = 'quebrado', dirty = 1");
    expect(await repo.getDirty()).toEqual([]);
  });

  it('exclusão sobe mesmo quando a linha ficou sem valores legíveis', async () => {
    await repo.save(medida('m1', T1));
    await db.run("UPDATE medidas_corporais SET valores = '{}'");
    await repo.delete('m1');
    const pendentes = await repo.getDirty();
    expect(pendentes).toHaveLength(1);
    expect(pendentes[0]).toMatchObject({ id: 'm1', valores: {} });
    expect(pendentes[0].deletedAt).not.toBeNull();
  });

  it('a migração zera o cursor do backup, para o aparelho reler as medidas que a versão antiga ignorou', async () => {
    const { migrations } = await import('../persistence/sqlite/migrations');
    const criacao = migrations.find((sql) => sql.includes('CREATE TABLE IF NOT EXISTS medidas_corporais'));
    expect(criacao).toContain("DELETE FROM settings WHERE key = '@sync/cursor'");
  });

  it('troca de conta: o pendente não sobe para a conta nova', async () => {
    await repo.save(medida('m1', T1));
    await repo.descartarPendencias();
    expect(await repo.getDirty()).toEqual([]);
    expect(await repo.list()).toHaveLength(1);
  });
});
