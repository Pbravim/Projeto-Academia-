import { readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { CHAVE_LIMPEZA_PENDENTE } from '../../../application/auth/contasNoAparelho';
import { AplicarBlocoDoDiaUseCase } from '../../../application/plano/use-cases/AplicarBlocoDoDiaUseCase';
import { createTestDatabase } from '../../../test/db-setup';
import { SQLitePlanoRepository } from '../../plano/SQLitePlanoRepository';
import { SQLitePlanosPrescritosLocais } from '../../plano/SQLitePlanosPrescritosLocais';

import { CHAVE_ID_DO_BACKUP } from './passosParaEsquecer';
import { CHAVE_DO_DONO, SQLiteDadosPorConta, TABELAS_POR_CONTA } from './SQLiteDadosPorConta';
import type { SQLiteDatabaseClient } from './SQLiteDatabaseClient';

const T = '2026-12-31T10:00:00.000Z';
const [A, B] = ['conta-a', 'conta-b'];
const emailDe = (conta: string) => `${conta}@example.test`;
let db: SQLiteDatabaseClient;
let dados: SQLiteDadosPorConta;

const ajuste = async (chave: string) => (await db.getFirst<{ value: string }>('SELECT value FROM settings WHERE key = ?', [chave]))?.value;
const definir = (chave: string, valor: string) =>
  db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [chave, valor]);
const contar = async (tabela: string, onde = '1 = 1') => (await db.getFirst<{ n: number }>(`SELECT count(*) AS n FROM ${tabela} WHERE ${onde}`))!.n;

beforeEach(() => {
  db = createTestDatabase();
  dados = new SQLiteDadosPorConta(db, {
    getItem: async (chave) => (await ajuste(chave)) ?? null, setItem: definir,
  }, () => T, { tentativas: 3, intervaloMs: 1 });
});

/** Registros pessoais da conta em uso: um de cada tabela. */
async function registrar(id: string) {
  await db.run('INSERT INTO registros_peso (id, peso_kg, data_registro, updated_at) VALUES (?, 80, ?, ?)', [id, T, T]);
  await db.run('INSERT INTO medidas_corporais (id, data_registro, valores, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [id, T, '{}', T, T]);
  await db.run('INSERT INTO sessao_treinos (id, treino_nome_snapshot, data_hora_inicio, status) VALUES (?, ?, ?, ?)', [id, 'A', T, 'finalizada']);
  await db.run(
    'INSERT INTO sessao_exercicios (id, sessao_treino_id, exercicio_id, ordem, nome_snapshot, grupo_muscular_snapshot, categoria_snapshot) VALUES (?, ?, ?, 1, ?, ?, ?)',
    [id, id, 'ex', 'Supino', 'Peito', 'forca']);
  await db.run('INSERT INTO series_registradas (id, sessao_exercicio_id, tipo_serie, ordem, carga_kg, repeticoes) VALUES (?, ?, ?, 1, 60, 8)', [id, id, 'valida']);
  await db.run('INSERT INTO serie_segmentos (id, serie_id, ordem, carga_kg, repeticoes, created_at) VALUES (?, ?, 2, 40, 6, ?)', [id, id, T]);
  await definir('perfil.sexo', id);
}
async function doPersonal(conta: string) {
  await db.run('INSERT INTO fichas_recebidas_locais (conta_id, id, versao, ficha) VALUES (?, ?, 1, ?)', [conta, `ficha-${conta}`, '{}']);
  await db.run('INSERT INTO sessoes_prescritas_locais (conta_id, id, prescricao_id, iniciada_em, estado, sessao) VALUES (?, ?, ?, ?, ?, ?)', [conta, `s-${conta}`, 'p', T, 'pendente', '{}']);
}
const plano = (nome: string) => ({
  id: 'publicado', versao: 1, vinculoId: 'v', nomePersonal: 'Pri', publicadoEm: T, nome,
  blocos: [{ nome: 'Base', objetivo: 'livre', semanas: 4, regra: 'livre', dias: [{ dia: 'seg', prescricaoId: 'p', nome: 'Ficha' }] }],
}) as never;

/** Em qualquer tabela do banco, alguma coluna de texto ainda cita o que procuramos? */
async function ondeAparece(trecho: string) {
  const achados: string[] = [];
  for (const { name } of await db.getAll<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")) {
    for (const linha of await db.getAll<Record<string, unknown>>(`SELECT * FROM "${name}"`)) {
      if (JSON.stringify(linha).includes(trecho)) achados.push(name);
    }
  }
  return achados;
}

describe('SQLiteDadosPorConta.esquecer', () => {
  it('conta em uso: apaga tudo dela, deixa o aparelho sem conta e não toca no que é de outra', async () => {
    await dados.acertar(B);
    await registrar('de-b');
    await doPersonal(B);
    await dados.acertar(A);
    await registrar('de-a');
    await doPersonal(A);
    await definir('@sync/account', emailDe(A));

    await dados.esquecer(A, emailDe(A));

    expect(await ondeAparece('de-a')).toEqual([]);
    expect(await ondeAparece(A)).toEqual([]);
    expect(await ajuste(CHAVE_DO_DONO)).toBe('-');
    for (const tabela of TABELAS_POR_CONTA) expect(await contar(tabela)).toBe(0);
    await dados.acertar(B);
    for (const tabela of TABELAS_POR_CONTA) expect(await contar(tabela, "id = 'de-b'")).toBe(1);
    expect(await ajuste('perfil.sexo')).toBe('de-b');
    expect(await contar('fichas_recebidas_locais', `conta_id = '${B}'`)).toBe(1);
    expect(await contar('sessoes_prescritas_locais', `conta_id = '${B}'`)).toBe(1);
  });

  it('conta já guardada (a sessão caiu antes): apaga o guardado e deixa os dados de quem está usando', async () => {
    await dados.acertar(A);
    await registrar('de-a');
    await dados.acertar(B);
    await registrar('de-b');
    await definir('@sync/account', emailDe(B));
    await db.run('UPDATE registros_peso SET dirty = 1');
    await dados.esquecer(A, emailDe(A));
    expect(await ondeAparece('de-a')).toEqual([]);
    expect(await ajuste(CHAVE_DO_DONO)).toBe(B);
    expect(await ajuste('perfil.sexo')).toBe('de-b');
    expect(await ajuste('@sync/account')).toBe(emailDe(B));
    expect(await contar('registros_peso', 'dirty = 1')).toBe(1);
  });

  it('entra na fila depois da troca de conta em curso, e repetir não faz mal', async () => {
    await dados.acertar(A);
    await registrar('de-a');
    const troca = dados.acertar(null);
    await Promise.all([troca, dados.esquecer(A, emailDe(A))]);
    await dados.esquecer(A, emailDe(A));
    expect(await ondeAparece('de-a')).toEqual([]);
    expect(await ajuste(CHAVE_DO_DONO)).toBe('-');
  });

  it('treinos, exercícios e planos do aparelho ficam, sem pendência que pudesse subir para outra conta', async () => {
    await dados.acertar(A);
    await db.run("INSERT INTO treinos (id, name, created_at, updated_at, dirty, arquivado_dirty) VALUES ('t', 'Meu treino', ?, ?, 1, 1)", [T, T]);
    await db.run('UPDATE planos SET dirty = 1');
    await definir('@sync/account', emailDe(A));
    await dados.esquecer(A, emailDe(A));
    expect(await db.getAll('SELECT id, dirty, arquivado_dirty FROM treinos')).toEqual([{ id: 't', dirty: 0, arquivado_dirty: 0 }]);
    expect(await contar('planos', 'dirty = 1')).toBe(0);
    expect(await ajuste('@sync/account')).toBeUndefined();
  });

  it('limpeza atrasada não tira as pendências de uma conta nova com o mesmo e-mail', async () => {
    const pendente = async () => (await db.getFirst<{ dirty: number }>("SELECT dirty FROM treinos WHERE id = 't'"))?.dirty;
    await dados.acertar(B);
    await db.run("INSERT INTO treinos (id, name, created_at, updated_at, dirty) VALUES ('t', 'Novo', ?, ?, 1)", [T, T]);
    await definir('@sync/account', emailDe(A));
    // Conectada, mesmo que a última cópia de segurança ainda seja da conta antiga.
    await definir(CHAVE_ID_DO_BACKUP, A);
    await dados.esquecer(A, emailDe(A));
    expect(await pendente()).toBe(1);
    // Fora do app, mas foi ela quem fez a última cópia de segurança.
    await dados.acertar(null);
    await definir(CHAVE_ID_DO_BACKUP, B);
    await dados.esquecer(A, emailDe(A));
    expect(await pendente()).toBe(1);
    expect(await ajuste('@sync/account')).toBe(emailDe(A));
    // Já a pendência que era mesmo da conta excluída sai.
    await definir(CHAVE_ID_DO_BACKUP, A);
    await dados.esquecer(A, emailDe(A));
    expect(await pendente()).toBe(0);
    expect(await ajuste(CHAVE_ID_DO_BACKUP)).toBeUndefined();
  });

  it('sem tocar nas pendências: treinos criados sem conta depois da queda continuam por enviar, e outra conta ainda é reconhecida', async () => {
    await dados.acertar(A);
    await registrar('de-a');
    await dados.acertar(null);
    await db.run("INSERT INTO treinos (id, name, created_at, updated_at, dirty, arquivado_dirty) VALUES ('t', 'Sem conta', ?, ?, 1, 1)", [T, T]);
    await definir('@sync/account', emailDe(A));
    await definir(CHAVE_ID_DO_BACKUP, A);
    await dados.esquecer(A, emailDe(A), { pendencias: false, soGuardados: true });
    expect(await ondeAparece('de-a')).toEqual([]);
    expect(await db.getAll('SELECT dirty, arquivado_dirty FROM treinos')).toEqual([{ dirty: 1, arquivado_dirty: 1 }]);
    // A marca fica: é por ela que o backup de outra conta sabe que o pendente não é dela.
    expect(await ajuste('@sync/account')).toBe(emailDe(A));
  });

  it('só guardados: recusa quando os dados em uso são da conta, sem apagar nada', async () => {
    await dados.acertar(A);
    await registrar('de-a');
    await doPersonal(A);
    await expect(dados.esquecer(A, emailDe(A), { pendencias: false, soGuardados: true })).rejects.toThrow('em_uso');
    for (const tabela of TABELAS_POR_CONTA) expect(await contar(tabela)).toBe(1);
    expect(await contar('fichas_recebidas_locais')).toBe(1);
  });

  it('a cópia exportada do banco não leva a lista de contas com pendência no aparelho', async () => {
    await definir(CHAVE_LIMPEZA_PENDENTE, JSON.stringify([{ conta: A, email: emailDe(A), situacao: 'recusada' }]));
    const arquivo = join(tmpdir(), `copia-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
    await db.exec(`VACUUM INTO '${arquivo.replace(/'/g, "''")}'`);
    try {
      expect(readFileSync(arquivo).includes(Buffer.from(emailDe(A)))).toBe(true);
      await dados.limparCopia(arquivo, B);
      expect(readFileSync(arquivo).includes(Buffer.from(emailDe(A)))).toBe(false);
    } finally {
      rmSync(arquivo, { force: true });
    }
    expect(await ajuste(CHAVE_LIMPEZA_PENDENTE)).toContain(emailDe(A));
  });

  it('o plano do personal sai, e o plano próprio volta a ser o que está em uso', async () => {
    await dados.acertar(A);
    const locais = new SQLitePlanosPrescritosLocais(db, () => T);
    const repositorio = new SQLitePlanoRepository(db, () => T);
    await locais.adotar(B, plano('Plano de B'), '2026-12-01');
    await locais.adotar(A, plano('Plano de A'), '2026-12-01');
    await new AplicarBlocoDoDiaUseCase(repositorio).execute(new Date(T));
    await db.run("INSERT INTO exercises (id, name, normalized_name, group_muscle, category, load_unit, is_custom, created_at, updated_at) VALUES ('prescrito-conta-a-x', 'X', 'x', 'g', 'c', 'kg', 1, ?, ?)", [T, T]);

    await dados.esquecer(A, emailDe(A));

    expect(await ondeAparece(A)).toEqual([]);
    expect(await contar('dias_plano_conectado')).toBe(0);
    expect(await repositorio.getAtivo()).toMatchObject({ id: 'plano-padrao', blocos: [{ nome: 'Bloco 1' }] });
    // O de outra conta do aparelho continua guardado para ela.
    expect((await locais.doPersonal(B)).map(({ ativo }) => ativo)).toEqual([false]);
  });

  it('falha no meio não apaga pela metade', async () => {
    await dados.acertar(A);
    await registrar('de-a');
    await db.exec("CREATE TRIGGER trava BEFORE DELETE ON registros_peso BEGIN SELECT RAISE(ABORT, 'nao'); END");
    await expect(dados.esquecer(A, emailDe(A))).rejects.toThrow('nao');
    for (const tabela of TABELAS_POR_CONTA) expect(await contar(tabela)).toBe(1);
    expect(await ajuste(CHAVE_DO_DONO)).toBe(A);
  });
});
