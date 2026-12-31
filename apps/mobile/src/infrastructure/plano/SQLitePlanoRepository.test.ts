import { beforeEach, describe, expect, it } from 'vitest';

import { AplicarBlocoDoDiaUseCase } from '../../application/plano/use-cases/AplicarBlocoDoDiaUseCase';
import { createTestDatabase, createTestDatabaseAtVersion } from '../../test/db-setup';
import { migrations, splitSqlStatements } from '../persistence/sqlite/migrations';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { SQLitePlanoRepository } from './SQLitePlanoRepository';
import { SQLitePlanoSemanalRepository } from './SQLitePlanoSemanalRepository';

const T = '2026-12-29T10:00:00.000Z';
let db: SQLiteDatabaseClient;
let repo: SQLitePlanoRepository;
let semanal: SQLitePlanoSemanalRepository;

async function criarTreino(id: string) {
  await db.run('INSERT INTO treinos (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)', [id, id, T, T]);
}

async function criarBloco(id: string, ordem: number, semanas: number | null) {
  await db.run(
    `INSERT INTO plano_blocos (id, plano_id, ordem, nome, objetivo, semanas, regra, updated_at)
     VALUES (?, 'plano-padrao', ?, ?, 'livre', ?, 'livre', ?)`,
    [id, ordem, id, semanas, T],
  );
}

beforeEach(async () => {
  db = createTestDatabase();
  repo = new SQLitePlanoRepository(db, () => T);
  semanal = new SQLitePlanoSemanalRepository(db);
  await criarTreino('tr-a');
  await criarTreino('tr-b');
});

describe('migração do plano em blocos', () => {
  it('todo aparelho ganha um plano padrão de um bloco sem fim, já aplicado', async () => {
    await expect(repo.getAtivo()).resolves.toEqual({
      id: 'plano-padrao', nome: 'Meu plano', dataInicio: null, blocoAplicadoId: 'bloco-padrao',
      blocos: [{ id: 'bloco-padrao', nome: 'Bloco 1', ordem: 1, objetivo: 'livre', semanas: null, regra: 'livre' }],
    });
  });

  it('o Plano da Semana que já existia continua intacto e vira a semana do bloco padrão', async () => {
    const antigo = createTestDatabaseAtVersion(migrations.length - 1);
    await antigo.run('INSERT INTO treinos (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)', ['tr-a', 'A', T, T]);
    await antigo.run("UPDATE plano_semanal SET treino_id = 'tr-a' WHERE dia_semana IN ('seg', 'qui')");
    for (const stmt of splitSqlStatements(migrations[migrations.length - 1])) await antigo.exec(stmt);

    const depois = new SQLitePlanoRepository(antigo);
    await expect(new SQLitePlanoSemanalRepository(antigo).getPlano()).resolves.toMatchObject({ seg: 'tr-a', ter: null, qui: 'tr-a' });
    await expect(depois.getSemanaDoBloco('bloco-padrao')).resolves.toMatchObject({ seg: 'tr-a', ter: null, qui: 'tr-a', dom: null });
  });

  it('recusa objetivo, regra e duração fora do combinado', async () => {
    const inserir = (coluna: string, valor: string) => db.run(
      `INSERT INTO plano_blocos (id, plano_id, ordem, nome, ${coluna}, updated_at) VALUES ('x', 'plano-padrao', 2, 'x', ${valor}, ?)`, [T]);
    await expect(inserir('objetivo', "'cardio'")).rejects.toThrow();
    await expect(inserir('regra', "'magica'")).rejects.toThrow();
    await expect(inserir('semanas', '0')).rejects.toThrow();
  });
});

describe('SQLitePlanoRepository', () => {
  it('lista os blocos na ordem e ignora os apagados', async () => {
    await criarBloco('b3', 3, 2);
    await criarBloco('b2', 2, 1);
    await db.run("UPDATE plano_blocos SET deleted_at = ? WHERE id = 'b3'", [T]);
    const plano = await repo.getAtivo();
    expect(plano?.blocos.map((b) => b.id)).toEqual(['bloco-padrao', 'b2']);
  });

  it('sem plano ativo devolve null', async () => {
    await db.run('UPDATE planos SET ativo = 0');
    await expect(repo.getAtivo()).resolves.toBeNull();
  });

  it('trocar de bloco guarda a semana do que sai e carrega a do que entra', async () => {
    await criarBloco('deload', 2, 1);
    await semanal.setDia('seg', 'tr-a');
    await semanal.setDia('qua', 'tr-b');
    await db.run("INSERT INTO plano_bloco_dias (bloco_id, dia_semana, treino_id) VALUES ('deload', 'ter', 'tr-b')");

    const antes = { dirty: 0, updated_at: '2020-01-01T00:00:00.000Z' };
    await db.run('UPDATE planos SET dirty = ?, updated_at = ?', [antes.dirty, antes.updated_at]);

    await expect(repo.aplicarBloco('deload')).resolves.toBe(true);

    await expect(semanal.getPlano()).resolves.toEqual({ seg: null, ter: 'tr-b', qua: null, qui: null, sex: null, sab: null, dom: null });
    await expect(repo.getSemanaDoBloco('bloco-padrao')).resolves.toMatchObject({ seg: 'tr-a', ter: null, qua: 'tr-b' });
    await expect(repo.getSemanaDoBloco('deload')).resolves.toMatchObject({ ter: 'tr-b', seg: null });
    // Qual bloco está em uso é assunto do aparelho: a troca não marca o plano como alterado.
    await expect(db.getFirst('SELECT bloco_aplicado_id, dirty, updated_at FROM planos'))
      .resolves.toEqual({ bloco_aplicado_id: 'deload', ...antes });

    // E a volta devolve a semana original, com o que mudou no meio do caminho.
    await semanal.setDia('sex', 'tr-a');
    await expect(repo.aplicarBloco('bloco-padrao')).resolves.toBe(true);
    await expect(semanal.getPlano()).resolves.toMatchObject({ seg: 'tr-a', ter: null, qua: 'tr-b', sex: null });
    await expect(repo.getSemanaDoBloco('deload')).resolves.toMatchObject({ ter: 'tr-b', sex: 'tr-a' });
  });

  it('não reaplica o bloco em uso nem aceita bloco de fora do plano ativo', async () => {
    await semanal.setDia('seg', 'tr-a');
    await expect(repo.aplicarBloco('bloco-padrao')).resolves.toBe(false);
    await expect(repo.aplicarBloco('nao-existe')).resolves.toBe(false);
    await expect(semanal.getPlano()).resolves.toMatchObject({ seg: 'tr-a' });
  });

  it('treino arquivado ou apagado não volta para a semana ao aplicar o bloco', async () => {
    await criarBloco('b2', 2, 1);
    await db.run("INSERT INTO plano_bloco_dias (bloco_id, dia_semana, treino_id) VALUES ('b2', 'seg', 'tr-a'), ('b2', 'ter', 'tr-b')");
    await db.run("UPDATE treinos SET arquivado = 1 WHERE id = 'tr-a'");
    await db.run("UPDATE treinos SET deleted_at = ? WHERE id = 'tr-b'", [T]);

    await repo.aplicarBloco('b2');
    await expect(semanal.getPlano()).resolves.toMatchObject({ seg: null, ter: null });
  });

  it('excluir um treino limpa também a semana modelo dos blocos fora de uso', async () => {
    await criarBloco('b2', 2, 1);
    await db.run("INSERT INTO plano_bloco_dias (bloco_id, dia_semana, treino_id) VALUES ('b2', 'seg', 'tr-a')");
    await semanal.clearTreino('tr-a');
    await expect(repo.getSemanaDoBloco('b2')).resolves.toMatchObject({ seg: null });
  });
});

describe('AplicarBlocoDoDiaUseCase', () => {
  const dia = (ano: number, mes: number, d: number) => new Date(ano, mes - 1, d, 12);

  it('plano padrão: nada a trocar', async () => {
    const r = await new AplicarBlocoDoDiaUseCase(repo).execute(dia(2027, 1, 4));
    expect(r?.trocouDeBloco).toBe(false);
    expect(r?.posicao.bloco.id).toBe('bloco-padrao');
  });

  it('quando o calendário entra no bloco seguinte, aplica a semana dele uma vez só', async () => {
    await db.run("UPDATE planos SET data_inicio = '2027-01-04'");
    await db.run("UPDATE plano_blocos SET semanas = 4 WHERE id = 'bloco-padrao'");
    await criarBloco('deload', 2, 1);
    await semanal.setDia('seg', 'tr-a');
    const useCase = new AplicarBlocoDoDiaUseCase(repo);

    await expect(useCase.execute(dia(2027, 1, 20))).resolves.toMatchObject({ trocouDeBloco: false });
    const virada = await useCase.execute(dia(2027, 2, 1));
    expect(virada).toMatchObject({ trocouDeBloco: true, posicao: { semanaNoPlano: 5, semanaNoBloco: 1 } });
    await expect(semanal.getPlano()).resolves.toMatchObject({ seg: null });
    await expect(useCase.execute(dia(2027, 2, 2))).resolves.toMatchObject({ trocouDeBloco: false });
  });

  it('sem plano ativo devolve null', async () => {
    await db.run('UPDATE planos SET ativo = 0');
    await expect(new AplicarBlocoDoDiaUseCase(repo).execute()).resolves.toBeNull();
  });
});
