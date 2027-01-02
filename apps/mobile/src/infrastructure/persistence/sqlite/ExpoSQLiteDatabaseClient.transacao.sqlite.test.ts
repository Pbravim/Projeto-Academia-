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
    await cliente.withTransaction(async (tx) => { await gravar('c'); await tx.withTransaction(() => gravar('d')); });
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
    await cliente.withTransaction(async (tx) => {
      await gravar('fora');
      await expect(tx.withTransaction(() => gravar('dentro'))).rejects.toThrow('busy');
      await tx.withTransaction(() => gravar('outra'));
    });
    await cliente.withTransaction(() => gravar('depois'));

    expect(await gravadas()).toEqual(['depois', 'fora', 'outra']);
  });

  it('se a de dentro não pôde ser desfeita, a de fora não confirma a metade que sobrou', async () => {
    falharEm('ROLLBACK TO SAVEPOINT sp1', 'io');
    await expect(cliente.withTransaction(async (tx) => {
      await gravar('fora');
      await tx.withTransaction(async () => { await gravar('dentro'); throw new Error('x'); }).catch(() => undefined);
    })).rejects.toThrow('io');
    await cliente.withTransaction(() => gravar('depois'));

    expect(await gravadas()).toEqual(['depois']);
  });
});

describe('transações de origens diferentes', () => {
  const pausa = () => new Promise((resolve) => { setTimeout(resolve, 1); });

  it('a segunda só começa quando a primeira termina, mesmo que a primeira falhe', async () => {
    const passos: string[] = [];
    const transacao = (nome: string, falha = false) => cliente.withTransaction(async () => {
      passos.push(`${nome} começa`);
      await gravar(nome);
      await pausa();
      passos.push(`${nome} termina`);
      if (falha) throw new Error(nome);
    });
    const resultados = await Promise.allSettled([transacao('a', true), transacao('b'), transacao('c')]);

    expect(resultados.map((x) => x.status)).toEqual(['rejected', 'fulfilled', 'fulfilled']);
    expect(passos).toEqual(['a começa', 'a termina', 'b começa', 'b termina', 'c começa', 'c termina']);
    expect(await gravadas()).toEqual(['b', 'c']);
  });

  it('quem espera demais desiste sem gravar e sem passar à frente nem travar quem vem depois', async () => {
    cliente = new ExpoSQLiteDatabaseClient('teste.db', logger, 20);
    let soltar!: () => void;
    const primeira = cliente.withTransaction(async () => { await gravar('longa'); await new Promise<void>((resolve) => { soltar = resolve; }); });
    await expect(cliente.withTransaction(() => gravar('desistiu'))).rejects.toThrow('database.transaction_wait_timeout');
    const terceira = cliente.withTransaction(() => gravar('depois'));
    await pausa();
    soltar();
    await Promise.all([primeira, terceira]);

    expect(await gravadas()).toEqual(['depois', 'longa']);
  });

  it('aninhar pelo cliente, e não pelo `tx`, falha e desfaz tudo em vez de esperar para sempre', async () => {
    cliente = new ExpoSQLiteDatabaseClient('teste.db', logger, 20);
    await expect(cliente.withTransaction(async () => {
      await gravar('fora');
      await cliente.withTransaction(() => gravar('dentro'));
    })).rejects.toThrow('database.transaction_wait_timeout');
    await cliente.withTransaction(() => gravar('depois'));

    expect(await gravadas()).toEqual(['depois']);
  });
});

describe('fechar a transação que ficou presa', () => {
  const prender = async () => {
    falharEm('COMMIT', 'busy');
    falharEm('ROLLBACK', 'io');
    await expect(cliente.withTransaction(() => gravar('perdida'))).rejects.toThrow('busy');
  };

  it('se o SQLite já a tinha fechado, segue sem erro', async () => {
    await prender();
    db.exec('ROLLBACK');

    await gravar('a');
    expect(await gravadas()).toEqual(['a']);
  });

  it('chamadas simultâneas esperam o mesmo ROLLBACK', async () => {
    await prender();
    const comandos: string[] = [];
    antesDe = (sql) => { comandos.push(sql); };
    await Promise.all([gravar('a'), gravar('b'), gravar('c')]);

    expect(comandos.filter((sql) => sql === 'ROLLBACK')).toHaveLength(1);
    expect(await gravadas()).toEqual(['a', 'b', 'c']);
  });

  it('fechar o banco encerra a transação presa: reaberto, não manda ROLLBACK', async () => {
    await prender();
    await cliente.close();
    db = new Database(':memory:');
    const comandos: string[] = [];
    antesDe = (sql) => { comandos.push(sql); };
    await gravar('a');

    expect(comandos).not.toContain('ROLLBACK');
    expect(await gravadas()).toEqual(['a']);
  });
});
