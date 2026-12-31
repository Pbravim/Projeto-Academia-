import { readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { createTestDatabase } from '../../../test/db-setup';

import { BancoOcupadoError, CHAVE_DO_DONO, SQLiteDadosPorConta, TABELAS_POR_CONTA } from './SQLiteDadosPorConta';
import type { SQLiteDatabaseClient } from './SQLiteDatabaseClient';

const T = '2026-12-31T10:00:00.000Z';
let db: SQLiteDatabaseClient;
let dados: SQLiteDadosPorConta;

beforeEach(() => {
  db = createTestDatabase();
  dados = new SQLiteDadosPorConta(db, ajustesDe(db), () => T, { tentativas: 3, intervaloMs: 1 });
});

/** Os ajustes do aparelho, na tabela `settings` do próprio banco, como no app. */
function ajustesDe(banco: SQLiteDatabaseClient) {
  return {
    getItem: async (chave: string) => (await banco.getFirst<{ value: string }>('SELECT value FROM settings WHERE key = ?', [chave]))?.value ?? null,
    setItem: async (chave: string, valor: string) => {
      await banco.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [chave, valor]);
    },
  };
}

const ajuste = async (chave: string, banco = db) => (await banco.getFirst<{ value: string }>('SELECT value FROM settings WHERE key = ?', [chave]))?.value;
async function definir(chave: string, valor: string) {
  await db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [chave, valor]);
}

async function peso(id: string, kg: number, dirty = 1) {
  await db.run('INSERT INTO registros_peso (id, peso_kg, data_registro, updated_at, dirty) VALUES (?, ?, ?, ?, ?)', [id, kg, T, T, dirty]);
}
async function medida(id: string) {
  await db.run('INSERT INTO medidas_corporais (id, data_registro, valores, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [id, T, '{"circ.cintura":84}', T, T]);
}
/** Uma sessão inteira: exercício, série e degrau, presos pelas chaves estrangeiras. */
async function sessao(id: string) {
  await db.run('INSERT INTO sessao_treinos (id, treino_id, treino_nome_snapshot, data_hora_inicio, status) VALUES (?, ?, ?, ?, ?)', [id, 't1', 'Treino A', T, 'finalizada']);
  await db.run(
    'INSERT INTO sessao_exercicios (id, sessao_treino_id, exercicio_id, ordem, nome_snapshot, grupo_muscular_snapshot, categoria_snapshot) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [`${id}-e`, id, 'ex1', 1, 'Supino', 'Peito', 'forca'],
  );
  await db.run('INSERT INTO series_registradas (id, sessao_exercicio_id, tipo_serie, ordem, carga_kg, repeticoes) VALUES (?, ?, ?, ?, ?, ?)', [`${id}-s`, `${id}-e`, 'valida', 1, 67.5, 8]);
  await db.run('INSERT INTO serie_segmentos (id, serie_id, ordem, carga_kg, repeticoes, created_at) VALUES (?, ?, ?, ?, ?, ?)', [`${id}-g`, `${id}-s`, 2, 50, 6, T]);
}
const ids = async (tabela: string) => (await db.getAll<{ id: string }>(`SELECT id FROM ${tabela} ORDER BY id`)).map((linha) => linha.id);
async function emUso() {
  const tudo: Record<string, string[]> = {};
  for (const tabela of TABELAS_POR_CONTA) tudo[tabela] = await ids(tabela);
  return tudo;
}
const vazio = Object.fromEntries(TABELAS_POR_CONTA.map((tabela) => [tabela, [] as string[]]));

describe('SQLiteDadosPorConta', () => {
  it('na primeira vez, o que já está no aparelho fica com quem está usando: conta conectada ou ninguém', async () => {
    await peso('p1', 80);
    await expect(dados.acertar('conta-a')).resolves.toBe(false);
    expect(await ajuste(CHAVE_DO_DONO)).toBe('conta-a');
    await expect(dados.dono()).resolves.toBe('conta-a');
    expect(await ids('registros_peso')).toEqual(['p1']);

    const outroBanco = createTestDatabase();
    const semConta = new SQLiteDadosPorConta(outroBanco, ajustesDe(outroBanco));
    await expect(semConta.dono()).resolves.toBeUndefined();
    await expect(semConta.acertar(null)).resolves.toBe(false);
    expect(await ajuste(CHAVE_DO_DONO, outroBanco)).toBe('-');
    await expect(semConta.dono()).resolves.toBeNull();
  });

  it('ao sair, o histórico da conta some das tabelas em uso; ao entrar de novo, volta inteiro e com as pendências de envio', async () => {
    await dados.acertar('conta-a');
    await peso('p1', 80.2);
    await peso('p2', 79.1, 0);
    await medida('m1');
    await sessao('s1');
    const antes = await db.getAll('SELECT * FROM series_registradas');

    await expect(dados.acertar(null)).resolves.toBe(true);
    expect(await emUso()).toEqual(vazio);

    await expect(dados.acertar('conta-a')).resolves.toBe(true);
    expect(await emUso()).toEqual({
      registros_peso: ['p1', 'p2'], medidas_corporais: ['m1'], sessao_treinos: ['s1'], sessao_exercicios: ['s1-e'], series_registradas: ['s1-s'], serie_segmentos: ['s1-g'],
    });
    expect(await db.getAll('SELECT * FROM series_registradas')).toEqual(antes);
    expect(await db.getAll('SELECT id, peso_kg, dirty FROM registros_peso ORDER BY id')).toEqual([{ id: 'p1', peso_kg: 80.2, dirty: 1 }, { id: 'p2', peso_kg: 79.1, dirty: 0 }]);
    expect(await db.getFirst('SELECT valores FROM medidas_corporais')).toEqual({ valores: '{"circ.cintura":84}' });
    // Nada fica para trás no espelho depois de devolvido.
    expect(await db.getAll('SELECT * FROM guardado_registros_peso')).toEqual([]);
  });

  it('duas contas no mesmo aparelho: cada uma só encontra os próprios registros', async () => {
    await dados.acertar('conta-a');
    await peso('pa', 80);
    await sessao('sa');
    await dados.acertar('conta-b');
    expect(await emUso()).toEqual(vazio);
    await peso('pb', 60);
    await sessao('sb');

    await dados.acertar('conta-a');
    expect(await ids('registros_peso')).toEqual(['pa']);
    expect(await ids('sessao_treinos')).toEqual(['sa']);
    await dados.acertar('conta-b');
    expect(await ids('registros_peso')).toEqual(['pb']);
    expect(await ids('series_registradas')).toEqual(['sb-s']);
  });

  it('quem entra adota o que foi registrado sem conta e recebe de volta o que era seu', async () => {
    await dados.acertar('conta-a');
    await peso('pa', 80);
    await dados.acertar(null);
    await peso('solto', 81);
    await sessao('solta');

    await dados.acertar('conta-a');
    expect(await ids('registros_peso')).toEqual(['pa', 'solto']);
    expect(await ids('sessao_treinos')).toEqual(['solta']);
    // Adotado é de quem adotou: some quando a conta sai.
    await dados.acertar(null);
    expect(await emUso()).toEqual(vazio);
  });

  it('registro que já está em uso prevalece sobre o guardado com o mesmo id', async () => {
    await dados.acertar('conta-a');
    await peso('p1', 80);
    await dados.acertar(null);
    await peso('p1', 99);
    await dados.acertar('conta-a');
    expect(await db.getAll('SELECT id, peso_kg FROM registros_peso')).toEqual([{ id: 'p1', peso_kg: 99 }]);
    expect(await db.getAll('SELECT * FROM guardado_registros_peso')).toEqual([]);
  });

  it('sexo e nascimento acompanham a conta', async () => {
    await dados.acertar('conta-a');
    await definir('perfil.sexo', 'feminino');
    await definir('perfil.nascimento', '1990-05-10');
    await dados.acertar('conta-b');
    expect(await ajuste('perfil.sexo')).toBe('');
    expect(await ajuste('perfil.nascimento')).toBe('');
    await definir('perfil.sexo', 'masculino');
    await dados.acertar('conta-a');
    expect(await ajuste('perfil.sexo')).toBe('feminino');
    expect(await ajuste('perfil.nascimento')).toBe('1990-05-10');
    await dados.acertar('conta-b');
    expect(await ajuste('perfil.sexo')).toBe('masculino');
  });

  it('coluna criada depois numa tabela passa a ser guardada; registro guardado antes dela volta com o valor padrão', async () => {
    await dados.acertar('conta-a');
    await peso('antigo', 80);
    await dados.acertar(null);
    await db.exec("ALTER TABLE registros_peso ADD COLUMN origem TEXT NOT NULL DEFAULT 'manual'");
    await dados.acertar('conta-a');
    expect(await db.getAll('SELECT id, origem FROM registros_peso')).toEqual([{ id: 'antigo', origem: 'manual' }]);
    await db.run("UPDATE registros_peso SET origem = 'balanca'");
    await dados.acertar('conta-b');
    await dados.acertar('conta-a');
    expect(await db.getAll('SELECT id, origem FROM registros_peso')).toEqual([{ id: 'antigo', origem: 'balanca' }]);
  });

  it('a mesma conta de novo não mexe em nada, e pedidos simultâneos rodam em fila', async () => {
    await dados.acertar('conta-a');
    await peso('p1', 80);
    await expect(dados.acertar('conta-a')).resolves.toBe(false);
    const resultados = await Promise.all([dados.acertar('conta-b'), dados.acertar('conta-a'), dados.acertar('conta-a')]);
    expect(resultados).toEqual([true, true, false]);
    expect(await ids('registros_peso')).toEqual(['p1']);
  });

  it('se a troca falha no meio, nada muda de lugar', async () => {
    await dados.acertar('conta-a');
    await peso('p1', 80);
    await sessao('s1');
    // Um espelho que não aceita a gravação faz a troca falhar depois de o peso já ter sido copiado.
    await db.exec('CREATE TABLE guardado_series_registradas (conta_id TEXT NOT NULL, id TEXT CHECK (id IS NULL))');
    await expect(dados.acertar(null)).rejects.toThrow(/CHECK/);
    expect(await ids('registros_peso')).toEqual(['p1']);
    expect(await ids('sessao_treinos')).toEqual(['s1']);
    expect(await ajuste(CHAVE_DO_DONO)).toBe('conta-a');
    // A fila segue funcionando depois de uma falha.
    await expect(dados.acertar('conta-a')).resolves.toBe(false);
  });

  it('com outra gravação em curso, espera; se ela não termina, desiste sem mexer em nada nem desfazer a gravação alheia', async () => {
    await dados.acertar('conta-a');
    await peso('p1', 80);
    await db.exec('BEGIN');
    await peso('em-curso', 70);
    await expect(dados.acertar(null)).rejects.toBeInstanceOf(BancoOcupadoError);
    await db.exec('COMMIT');
    expect(await ids('registros_peso')).toEqual(['em-curso', 'p1']);
    expect(await ajuste(CHAVE_DO_DONO)).toBe('conta-a');

    // A gravação alheia termina durante a espera: a troca acontece inteira.
    await db.exec('BEGIN');
    const paciente = new SQLiteDadosPorConta(db, ajustesDe(db), () => T, { tentativas: 50, intervaloMs: 2 });
    const troca = paciente.acertar(null);
    await new Promise((resolve) => setTimeout(resolve, 10));
    await db.exec('COMMIT');
    await expect(troca).resolves.toBe(true);
    expect(await emUso()).toEqual(vazio);
    await paciente.acertar('conta-a');
    expect(await ids('registros_peso')).toEqual(['em-curso', 'p1']);
  });

  it('coluna obrigatória criada enquanto a conta estava fora: o registro guardado volta com o valor padrão, mesmo depois de outra conta alargar o espelho', async () => {
    await dados.acertar('conta-a');
    await peso('pa', 80);
    await sessao('sa');
    await dados.acertar('conta-b');
    await db.exec("ALTER TABLE registros_peso ADD COLUMN origem TEXT NOT NULL DEFAULT 'manual'");
    await db.exec('ALTER TABLE sessao_treinos ADD COLUMN esforco INTEGER NOT NULL DEFAULT 5');
    await peso('pb', 60);
    // B sai: o espelho ganha as colunas novas, e os registros de A nele ficam sem valor nelas.
    await dados.acertar(null);
    await dados.acertar('conta-a');
    expect(await db.getAll('SELECT id, origem FROM registros_peso')).toEqual([{ id: 'pa', origem: 'manual' }]);
    expect(await db.getAll('SELECT id, esforco FROM sessao_treinos')).toEqual([{ id: 'sa', esforco: 5 }]);
    expect(await ids('series_registradas')).toEqual(['sa-s']);
    // Troca direta de A para B, sem passar por "sem conta".
    await dados.acertar('conta-b');
    expect(await db.getAll('SELECT id, origem FROM registros_peso')).toEqual([{ id: 'pb', origem: 'manual' }]);
  });

  it('conta e valores com aspas não quebram a troca', async () => {
    const estranha = "conta'x";
    await dados.acertar(estranha);
    await definir('perfil.sexo', "D'Ávila");
    await peso('p1', 80);
    await dados.acertar(null);
    expect(await ajuste('perfil.sexo')).toBe('');
    expect(await emUso()).toEqual(vazio);
    await dados.acertar(estranha);
    expect(await ajuste('perfil.sexo')).toBe("D'Ávila");
    expect(await ids('registros_peso')).toEqual(['p1']);
  });

  it('a cópia do banco para exportar sai sem nada de outras contas, nem em páginas livres, e o banco em uso fica intacto', async () => {
    await dados.acertar('conta-a');
    for (let i = 0; i < 300; i += 1) await db.run('INSERT INTO registros_peso (id, peso_kg, data_registro, observacao, updated_at) VALUES (?, ?, ?, ?, ?)', [`peso-da-ana-${i}`, 80, T, `segredo-da-ana-${i}`, T]);
    await definir('perfil.nascimento', '1990-05-10');
    await db.exec('CREATE TABLE fichas_de_teste (conta_id TEXT NOT NULL, nome TEXT)');
    await db.run('INSERT INTO fichas_de_teste (conta_id, nome) VALUES (?, ?), (?, ?)', ['conta-a', 'ficha-da-ana', 'conta-b', 'ficha-do-bruno']);
    await dados.acertar('conta-b');
    await peso('peso-do-bruno', 60);
    const arquivo = join(tmpdir(), `dados-por-conta-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
    await db.exec(`VACUUM INTO '${arquivo.replace(/'/g, "''")}'`);
    try {
      // Antes da limpeza, a cópia leva tudo o que está guardado da outra conta.
      expect(readFileSync(arquivo).includes(Buffer.from('segredo-da-ana-7'))).toBe(true);
      await dados.limparCopia(arquivo, 'conta-b');
      const bytes = readFileSync(arquivo);
      for (const trecho of ['guardado_registros_peso', 'segredo-da-ana', 'peso-da-ana', 'ficha-da-ana', '1990-05-10']) {
        expect(bytes.includes(Buffer.from(trecho)), trecho).toBe(false);
      }
      for (const trecho of ['peso-do-bruno', 'ficha-do-bruno']) expect(bytes.includes(Buffer.from(trecho)), trecho).toBe(true);
      // A cópia foi solta: uma segunda exportação funciona.
      await dados.limparCopia(arquivo, 'conta-b');
    } finally {
      rmSync(arquivo, { force: true });
    }
    // O banco do aparelho continua com tudo: A volta e encontra o que era dela.
    await dados.acertar('conta-a');
    expect(await ids('registros_peso')).toHaveLength(300);
    expect(await ajuste('perfil.nascimento')).toBe('1990-05-10');
  });

  it('sem conta conectada, a cópia sai sem as linhas de qualquer conta', async () => {
    await dados.acertar(null);
    await db.exec('CREATE TABLE fichas_de_teste (conta_id TEXT NOT NULL, nome TEXT)');
    await db.run('INSERT INTO fichas_de_teste (conta_id, nome) VALUES (?, ?)', ['conta-a', 'ficha-da-ana']);
    await peso('peso-sem-conta', 70);
    const arquivo = join(tmpdir(), `dados-por-conta-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
    await db.exec(`VACUUM INTO '${arquivo.replace(/'/g, "''")}'`);
    try {
      await dados.limparCopia(arquivo, null);
      const bytes = readFileSync(arquivo);
      expect(bytes.includes(Buffer.from('ficha-da-ana'))).toBe(false);
      expect(bytes.includes(Buffer.from('peso-sem-conta'))).toBe(true);
    } finally {
      rmSync(arquivo, { force: true });
    }
  });

  it('quem importa um arquivo de banco fica com os dados em uso dele', async () => {
    await dados.acertar('conta-a');
    await peso('importado', 80);
    await dados.assumir(null);
    await expect(dados.dono()).resolves.toBeNull();
    await expect(dados.acertar(null)).resolves.toBe(false);
    expect(await ids('registros_peso')).toEqual(['importado']);
    await dados.assumir('conta-b');
    await expect(dados.acertar('conta-b')).resolves.toBe(false);
    expect(await ids('registros_peso')).toEqual(['importado']);
  });
});
