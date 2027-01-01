import Database from 'better-sqlite3';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ExpoSQLiteDatabaseClient } from './ExpoSQLiteDatabaseClient';

/** #306: cliente de produção sobre SQLite real, com falhas no COMMIT, no ROLLBACK e nos savepoints. */

let db: Database;
/** Chamado antes de cada comando; lança para simular a falha dele. */
let antesDe: (sql: string) => void;

vi.mock('expo-sqlite', () => ({
  openDatabaseAsync: async () => ({
    execAsync: async (sql: string) => { db.exec(sql); },
    runAsync: async (sql: string, params: unknown[] = []) => {
      antesDe(sql);
      return { changes: db.prepare(sql).run(...params).changes };
    },
    getFirstAsync: async (sql: string, params: unknown[] = []) => db.prepare(sql).get(...params) ?? null,
    getAllAsync: async (sql: string, params: unknown[] = []) => db.prepare(sql).all(...params),
    closeAsync: async () => { db.close(); },
  }),
}));

const logger = { info: vi.fn(), error: vi.fn() };
let cliente: ExpoSQLiteDatabaseClient;

const gravar = (chave: string) => cliente.setSetting(chave, 'x');
const gravadas = async () => (await cliente.getAll<{ key: string }>("SELECT key FROM settings WHERE value = 'x' ORDER BY key")).map((l) => l.key);
/** Falha as próximas `vezes` execuções de `comando`. */
const falharEm = (comando: string, mensagem: string, vezes = 1) => {
  const anterior = antesDe;
  let restam = vezes;
  antesDe = (sql) => {
    anterior(sql);
    if (sql === comando && restam > 0) { restam -= 1; throw new Error(mensagem); }
  };
};

beforeEach(async () => {
  db = new Database(':memory:');
  antesDe = () => undefined;
  vi.clearAllMocks();
  cliente = new ExpoSQLiteDatabaseClient('teste.db', logger);
  await cliente.exec('SELECT 1');
});

describe('withTransaction quando o COMMIT falha', () => {
  it('COMMIT recusado pelo SQLite: devolve o erro dele, desfaz tudo e as gravações seguintes funcionam', async () => {
    await expect(cliente.withTransaction(async () => {
      await gravar('perdida');
      await cliente.run('PRAGMA defer_foreign_keys = ON');
      await cliente.run(`INSERT INTO series_registradas (id, sessao_exercicio_id, ordem) VALUES ('orfa', 'nao-existe', 1)`);
    })).rejects.toThrow(/FOREIGN KEY/);

    await cliente.withTransaction(() => gravar('a'));
    await expect(cliente.withTransaction(async () => { await gravar('b'); throw new Error('desistiu'); })).rejects.toThrow('desistiu');
    await cliente.withTransaction(async () => { await gravar('c'); await cliente.withTransaction(() => gravar('d')); });
    await gravar('e');

    expect(await gravadas()).toEqual(['a', 'c', 'd', 'e']);
    // Nada ficou preso numa transação aberta: um ROLLBACK agora não tem o que desfazer.
    expect(() => db.exec('ROLLBACK')).toThrow(/no transaction is active/);
  });

  it('quando o SQLite já desfez tudo sozinho, o erro que chega é o do COMMIT', async () => {
    antesDe = (sql) => { if (sql === 'COMMIT') { antesDe = () => undefined; db.exec('ROLLBACK'); throw new Error('disk full'); } };

    await expect(cliente.withTransaction(() => gravar('perdida'))).rejects.toThrow('disk full');
    await cliente.withTransaction(() => gravar('a'));

    expect(await gravadas()).toEqual(['a']);
    expect(logger.error).not.toHaveBeenCalled();
  });
});

describe('withTransaction quando o ROLLBACK também falha', () => {
  it('fecha a transação presa antes do próximo comando, avulso ou em transação', async () => {
    falharEm('COMMIT', 'busy');
    falharEm('ROLLBACK', 'io');
    await expect(cliente.withTransaction(() => gravar('perdida'))).rejects.toThrow('busy');
    expect(logger.error).toHaveBeenCalledWith('database.rollback_failed', expect.objectContaining({ message: 'io' }));

    await Promise.all([gravar('a'), gravar('b')]);
    await cliente.withTransaction(() => gravar('c'));

    expect(await gravadas()).toEqual(['a', 'b', 'c']);
    expect(() => db.exec('ROLLBACK')).toThrow(/no transaction is active/);
  });

  it('enquanto ela não fecha, gravar falha com erro, em vez de gravar numa transação que será perdida', async () => {
    falharEm('COMMIT', 'busy');
    falharEm('ROLLBACK', 'io', 2);
    await expect(cliente.withTransaction(() => gravar('perdida'))).rejects.toThrow('busy');

    await expect(gravar('a')).rejects.toThrow('io');
    await gravar('b');

    expect(await gravadas()).toEqual(['b']);
  });
});

describe('transação dentro de transação', () => {
  it('RELEASE que falha desfaz só a de dentro; a de fora ainda pode confirmar', async () => {
    falharEm('RELEASE SAVEPOINT sp1', 'busy');
    await cliente.withTransaction(async () => {
      await gravar('fora');
      await expect(cliente.withTransaction(() => gravar('dentro'))).rejects.toThrow('busy');
      await cliente.withTransaction(() => gravar('outra'));
    });
    await cliente.withTransaction(() => gravar('depois'));

    expect(await gravadas()).toEqual(['depois', 'fora', 'outra']);
  });

  it('se a de dentro não pôde ser desfeita, a de fora não confirma a metade que sobrou', async () => {
    falharEm('ROLLBACK TO SAVEPOINT sp1', 'io');
    await expect(cliente.withTransaction(async () => {
      await gravar('fora');
      await cliente.withTransaction(async () => { await gravar('dentro'); throw new Error('x'); }).catch(() => undefined);
    })).rejects.toThrow('io');
    await cliente.withTransaction(() => gravar('depois'));

    expect(await gravadas()).toEqual(['depois']);
  });
});
