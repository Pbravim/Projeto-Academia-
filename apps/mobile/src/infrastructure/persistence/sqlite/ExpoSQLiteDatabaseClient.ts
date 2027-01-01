import * as SQLite from 'expo-sqlite';

import type { DatabaseExportPort } from '../../../domain/dashboard/ports/DatabaseExportPort';
import type { TransactionPort } from '../../../domain/shared/ports/TransactionPort';
import { nowIso } from '../../../shared/utils/syncStamp';
import type { AppLogger } from '../../logging/AppLogger';

import { migrations, MIGRATIONS_SEM_FK, splitSqlStatements } from './migrations';
import type { SQLiteBindParams, SQLiteDatabaseClient } from './SQLiteDatabaseClient';

function semTransacaoAberta(erro: unknown): boolean {
  return /no transaction is active/i.test(erro instanceof Error ? erro.message : String(erro));
}

interface EstadoDaTransacao {
  /** Um savepoint não pôde ser desfeito: a transação de fora não pode confirmar o que sobrou dele. */
  savepointNaoDesfeito: { erro: unknown } | null;
}

/** Outra transação não terminou a tempo. Nada foi gravado: tentar de novo é seguro. */
export class EsperaDaTransacaoEsgotadaError extends Error {
  constructor() {
    super('database.transaction_wait_timeout');
    this.name = 'EsperaDaTransacaoEsgotadaError';
  }
}

export class ExpoSQLiteDatabaseClient implements SQLiteDatabaseClient, DatabaseExportPort, TransactionPort {
  private databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;
  private migrationPromise: Promise<void> | null = null;
  private fila: Promise<void> = Promise.resolve();
  /** O ROLLBACK falhou e a transação pode continuar aberta: nada roda antes de fechá-la. */
  private transacaoPresa = false;
  private fechandoTransacaoPresa: Promise<void> | null = null;

  constructor(
    private readonly databaseName: string,
    private readonly logger: AppLogger,
    private readonly esperaMaximaMs = 15_000
  ) {}

  get databaseFileName(): string {
    return this.databaseName;
  }

  /** Maior PRAGMA user_version que este build conhece (última migração aplicável). */
  get supportedSchemaVersion(): number {
    return migrations.length;
  }

  async close(): Promise<void> {
    if (!this.databasePromise) return;
    try {
      const database = await this.databasePromise;
      await database.closeAsync();
    } catch (error) {
      this.logger.error('database.close_failed', error);
    } finally {
      this.databasePromise = null;
      this.migrationPromise = null;
      this.transacaoPresa = false;
    }
  }

  async checkpointWal(): Promise<void> {
    if (!this.databasePromise) return;
    const database = await this.getReadyDatabase();
    await database.execAsync('PRAGMA wal_checkpoint(FULL);');
  }

  async exec(statement: string): Promise<void> {
    const database = await this.getReadyDatabase();
    await database.execAsync(statement);
  }

  async run(statement: string, params: SQLiteBindParams = []): Promise<void> {
    const database = await this.getReadyDatabase();
    await database.runAsync(statement, params);
  }

  async runWithChanges(statement: string, params: SQLiteBindParams = []): Promise<number> {
    const database = await this.getReadyDatabase();
    const result = await database.runAsync(statement, params);
    return result.changes;
  }

  async getFirst<T>(statement: string, params: SQLiteBindParams = []): Promise<T | null> {
    const database = await this.getReadyDatabase();
    const row = await database.getFirstAsync<T>(statement, params);
    return row ?? null;
  }

  async getAll<T>(statement: string, params: SQLiteBindParams = []): Promise<T[]> {
    const database = await this.getReadyDatabase();
    return database.getAllAsync<T>(statement, params);
  }

  /**
   * Uma transação por vez: as de origens diferentes (sync, registro de série) esperam a vez. Juntas na mesma
   * conexão, uma confirmaria ou desfaria o que é da outra.
   *
   * Para aninhar, use o `tx` que o corpo recebe: só ele abre um savepoint. Chamar `withTransaction` do cliente
   * dentro do corpo espera por si mesmo e falha com `EsperaDaTransacaoEsgotadaError`, desfazendo a de fora.
   * @throws {EsperaDaTransacaoEsgotadaError} a vez não chegou a tempo; nada foi executado.
   */
  async withTransaction<T>(fn: (tx: TransactionPort) => Promise<T>): Promise<T> {
    const sairDaFila = await this.entrarNaFila();
    try {
      return await this.executarNivel(0, { savepointNaoDesfeito: null }, fn);
    } finally {
      sairDaFila();
    }
  }

  private async entrarNaFila(): Promise<() => void> {
    const anterior = this.fila;
    let liberar!: () => void;
    const minhaVez = new Promise<void>((resolve) => { liberar = resolve; });
    this.fila = anterior.then(() => minhaVez);
    let relogio: ReturnType<typeof setTimeout> | undefined;
    const limite = new Promise<never>((_, reject) => {
      relogio = setTimeout(() => reject(new EsperaDaTransacaoEsgotadaError()), this.esperaMaximaMs);
    });
    try {
      await Promise.race([anterior, limite]);
      return liberar;
    } catch (erro) {
      // Desistiu: o lugar fica vago, e quem vem depois continua esperando só quem está à frente.
      liberar();
      throw erro;
    } finally {
      clearTimeout(relogio);
    }
  }

  private async executarNivel<T>(depth: number, estado: EstadoDaTransacao, fn: (tx: TransactionPort) => Promise<T>): Promise<T> {
    await this.run(depth === 0 ? 'BEGIN' : `SAVEPOINT sp${depth}`);
    try {
      const result = await fn({ withTransaction: (interna) => this.executarNivel(depth + 1, estado, interna) });
      if (estado.savepointNaoDesfeito) throw estado.savepointNaoDesfeito.erro;
      await this.run(depth === 0 ? 'COMMIT' : `RELEASE SAVEPOINT sp${depth}`);
      return result;
    } catch (err) {
      await this.desfazer(depth, estado);
      throw err;
    }
  }

  /** Nunca lança: quem chamou precisa receber o erro original, não o do ROLLBACK. */
  private async desfazer(depth: number, estado: EstadoDaTransacao): Promise<void> {
    try {
      await this.run(depth === 0 ? 'ROLLBACK' : `ROLLBACK TO SAVEPOINT sp${depth}`);
    } catch (erro) {
      // Em erro grave (disco cheio, E/S) o SQLite já desfaz tudo sozinho.
      if (depth === 0 && semTransacaoAberta(erro)) return;
      this.logger.error('database.rollback_failed', erro);
      if (depth === 0) this.transacaoPresa = true;
      else estado.savepointNaoDesfeito = { erro };
    }
  }

  /** Sem isto, as gravações seguintes entrariam na transação presa e sumiriam ao fechar o app. */
  private async fecharTransacaoPresa(database: SQLite.SQLiteDatabase): Promise<void> {
    this.fechandoTransacaoPresa ??= (async () => {
      try {
        await database.runAsync('ROLLBACK', []);
      } catch (erro) {
        if (!semTransacaoAberta(erro)) throw erro;
      }
      this.transacaoPresa = false;
    })().finally(() => { this.fechandoTransacaoPresa = null; });
    await this.fechandoTransacaoPresa;
  }

  async getSetting(key: string): Promise<string | null> {
    const row = await this.getFirst<{ value: string }>('SELECT value FROM settings WHERE key = ? LIMIT 1', [key]);
    return row?.value ?? null;
  }

  async setSetting(key: string, value: string): Promise<void> {
    // ON CONFLICT DO UPDATE, nao REPLACE: REPLACE apagaria server_rev/deleted_at
    // (colunas de sync adicionadas na migration v16/v19) a cada re-save local.
    await this.run(
      `INSERT INTO settings (key, value, updated_at, dirty)
       VALUES (?, ?, ?, 1)
       ON CONFLICT(key) DO UPDATE SET
         value = excluded.value,
         updated_at = excluded.updated_at,
         dirty = 1`,
      [key, value, nowIso()]
    );
  }

  private async getReadyDatabase(): Promise<SQLite.SQLiteDatabase> {
    if (!this.databasePromise) {
      this.databasePromise = SQLite.openDatabaseAsync(this.databaseName);
    }

    const database = await this.databasePromise;

    if (!this.migrationPromise) {
      this.migrationPromise = this.runMigrations(database);
    }

    await this.migrationPromise;
    if (this.transacaoPresa) await this.fecharTransacaoPresa(database);

    return database;
  }

  private async runMigrations(database: SQLite.SQLiteDatabase): Promise<void> {
    await database.execAsync('PRAGMA journal_mode = WAL;');
    await database.execAsync('PRAGMA foreign_keys = ON;');

    const versionRow = await database.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    const currentVersion = versionRow?.user_version ?? 0;

    for (let i = currentVersion; i < migrations.length; i++) {
      const stepNumber = i + 1;
      // Rebuilds de tabela referenciada por FK (ex.: v25) não aplicam com
      // foreign_keys=ON — SQLite não permite alternar o pragma dentro de uma
      // transação, então o OFF/ON fica FORA do BEGIN/COMMIT do step.
      const semFk = MIGRATIONS_SEM_FK.has(stepNumber);
      if (semFk) {
        await database.execAsync('PRAGMA foreign_keys = OFF;');
      }
      // Step + bump do user_version em UMA transação: um crash no meio de um
      // rebuild (ex.: entre DROP e RENAME da v22) deixava o banco irreparável
      // no boot seguinte. Com rollback, o step inteiro é re-tentável.
      await database.execAsync('BEGIN IMMEDIATE');
      try {
        await this.runMigrationStep(database, migrations[i]);
        await database.execAsync(`PRAGMA user_version = ${stepNumber}`);
        await database.execAsync('COMMIT');
      } catch (err) {
        await database.execAsync('ROLLBACK').catch(() => undefined);
        if (semFk) {
          await database.execAsync('PRAGMA foreign_keys = ON;').catch(() => undefined);
        }
        throw err;
      }
      if (semFk) {
        // Checagem DIAGNOSTICA, nao protetora (achado 6, review-33a-1): roda
        // DEPOIS do COMMIT, entao uma violacao aqui nao impede o step de ficar
        // gravado (user_version ja avancou) — so lanca, derrubando o boot atual.
        // Mover para antes do COMMIT bloquearia o boot para sempre num
        // device com orfao pre-existente; como a copia e 1:1 e a FK do filho
        // aponta por nome, essa violacao so viria de um orfao anterior a
        // foreign_keys=ON no runner (26812c9, 2026-05-27) — caso teorico.
        const violations = await database.getAllAsync('PRAGMA foreign_key_check');
        await database.execAsync('PRAGMA foreign_keys = ON;');
        if (violations.length > 0) {
          throw new Error(`database.migration_fk_check_failed: step ${stepNumber}`);
        }
      }
      this.logger.info('database.migration_applied', { version: stepNumber });
    }

    // Always verify critical columns exist — guards against any migration history on old devices.
    await this.ensureColumns(database);

    this.logger.info('database.ready', {
      databaseName: this.databaseName,
      version: Math.max(currentVersion, migrations.length),
    });
  }

  private async runMigrationStep(database: SQLite.SQLiteDatabase, migration: string): Promise<void> {
    const statements = splitSqlStatements(migration);

    for (const stmt of statements) {
      try {
        await database.execAsync(stmt + ';');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/duplicate column name/i.test(msg)) {
          this.logger.info('database.migration_column_exists', { hint: stmt.slice(0, 80) });
        } else {
          throw err;
        }
      }
    }
  }

  private async ensureColumns(database: SQLite.SQLiteDatabase): Promise<void> {
    const required: { table: string; column: string; type: string; defaultValue?: string }[] = [
      { table: 'treino_exercicios', column: 'series_recomendadas',       type: 'INTEGER' },
      { table: 'treino_exercicios', column: 'execucoes_recomendadas',    type: 'INTEGER' },
      { table: 'treino_exercicios', column: 'carga_padrao',              type: 'REAL'    },
      { table: 'treino_exercicios', column: 'tempo_descanso_segundos',   type: 'INTEGER' },
      { table: 'treino_exercicios', column: 'metodo',                   type: 'TEXT',   defaultValue: "'normal'" },
      { table: 'treino_exercicios', column: 'grupo_id',                 type: 'TEXT'    },
      { table: 'sessao_exercicios', column: 'series_recomendadas',       type: 'INTEGER' },
      { table: 'sessao_exercicios', column: 'execucoes_recomendadas',    type: 'INTEGER' },
      { table: 'sessao_exercicios', column: 'carga_padrao',              type: 'REAL'    },
      { table: 'sessao_exercicios', column: 'tempo_descanso_segundos',      type: 'INTEGER' },
      { table: 'sessao_exercicios', column: 'metodo',                      type: 'TEXT',   defaultValue: "'normal'" },
      { table: 'sessao_exercicios', column: 'grupo_id',                    type: 'TEXT'    },
      { table: 'exercises',         column: 'musculo_alvo',                type: 'TEXT'    },
      { table: 'sessao_exercicios', column: 'substituido_por_exercicio_id', type: 'TEXT'    },
      { table: 'sessao_exercicios', column: 'substituicao_motivo',          type: 'TEXT'    },
      { table: 'sessao_exercicios', column: 'musculo_alvo_snapshot',        type: 'TEXT'    },
      { table: 'sessao_exercicios', column: 'nome_original_snapshot',       type: 'TEXT'    },
      { table: 'exercises',           column: 'deleted_at', type: 'TEXT'    },
      { table: 'exercises',           column: 'dirty',      type: 'INTEGER', defaultValue: '1' },
      { table: 'exercises',           column: 'server_rev', type: 'INTEGER' },
      { table: 'treinos',             column: 'deleted_at', type: 'TEXT'    },
      { table: 'treinos',             column: 'dirty',      type: 'INTEGER', defaultValue: '1' },
      { table: 'treinos',             column: 'server_rev', type: 'INTEGER' },
      { table: 'treino_exercicios',   column: 'updated_at', type: 'TEXT'    },
      { table: 'treino_exercicios',   column: 'deleted_at', type: 'TEXT'    },
      { table: 'treino_exercicios',   column: 'dirty',      type: 'INTEGER', defaultValue: '1' },
      { table: 'treino_exercicios',   column: 'server_rev', type: 'INTEGER' },
      { table: 'sessao_treinos',      column: 'updated_at', type: 'TEXT'    },
      { table: 'sessao_treinos',      column: 'deleted_at', type: 'TEXT'    },
      { table: 'sessao_treinos',      column: 'dirty',      type: 'INTEGER', defaultValue: '1' },
      { table: 'sessao_treinos',      column: 'server_rev', type: 'INTEGER' },
      { table: 'sessao_exercicios',   column: 'updated_at', type: 'TEXT'    },
      { table: 'sessao_exercicios',   column: 'deleted_at', type: 'TEXT'    },
      { table: 'sessao_exercicios',   column: 'dirty',      type: 'INTEGER', defaultValue: '1' },
      { table: 'sessao_exercicios',   column: 'server_rev', type: 'INTEGER' },
      { table: 'series_registradas',  column: 'updated_at', type: 'TEXT'    },
      { table: 'series_registradas',  column: 'deleted_at', type: 'TEXT'    },
      { table: 'series_registradas',  column: 'dirty',      type: 'INTEGER', defaultValue: '1' },
      { table: 'series_registradas',  column: 'server_rev', type: 'INTEGER' },
      { table: 'registros_peso',      column: 'updated_at', type: 'TEXT'    },
      { table: 'registros_peso',      column: 'deleted_at', type: 'TEXT'    },
      { table: 'registros_peso',      column: 'dirty',      type: 'INTEGER', defaultValue: '1' },
      { table: 'registros_peso',      column: 'server_rev', type: 'INTEGER' },
    ];

    // Group columns by table to minimize PRAGMA queries
    const byTable = new Map<string, { column: string; type: string; defaultValue?: string }[]>();
    for (const col of required) {
      const list = byTable.get(col.table) ?? [];
      list.push({ column: col.column, type: col.type, defaultValue: col.defaultValue });
      byTable.set(col.table, list);
    }

    for (const [table, cols] of byTable) {
      const info = await database.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
      const existing = new Set(info.map((c) => c.name));
      for (const { column, type, defaultValue } of cols) {
        if (!existing.has(column)) {
          const def = defaultValue ? ` NOT NULL DEFAULT ${defaultValue}` : '';
          await database.execAsync(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}${def};`);
          this.logger.info('database.column_added', { table, column });
        }
      }
    }
  }
}
