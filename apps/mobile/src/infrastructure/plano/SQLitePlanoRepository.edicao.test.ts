import { beforeEach, describe, expect, it } from 'vitest';

import { SalvarPlanoUseCase } from '../../application/plano/use-cases/SalvarPlanoUseCase';
import { SetDiaDoBlocoUseCase } from '../../application/plano/use-cases/SetDiaDoBlocoUseCase';
import { type EstruturaPlano, EstruturaPlanoInvalidaError } from '../../domain/plano/entities/EstruturaPlano';
import { createTestDatabase } from '../../test/db-setup';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { SQLitePlanoRepository } from './SQLitePlanoRepository';
import { SQLitePlanoSemanalRepository } from './SQLitePlanoSemanalRepository';

const T = '2026-12-29T10:00:00.000Z';
const dia = (ano: number, mes: number, d: number) => new Date(ano, mes - 1, d, 12);
let db: SQLiteDatabaseClient;
let repo: SQLitePlanoRepository;
let semanal: SQLitePlanoSemanalRepository;
let seq: number;

beforeEach(async () => {
  db = createTestDatabase();
  seq = 0;
  repo = new SQLitePlanoRepository(db, () => T, () => `novo-${++seq}`);
  semanal = new SQLitePlanoSemanalRepository(db);
  for (const id of ['tr-a', 'tr-b']) {
    await db.run('INSERT INTO treinos (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)', [id, id, T, T]);
  }
  await db.run('UPDATE planos SET dirty = 0');
  await db.run('UPDATE plano_blocos SET dirty = 0');
});

const cicloDe = (padrao = 'bloco-padrao'): EstruturaPlano => ({
  nome: ' Hipertrofia verão ',
  dataInicio: '2027-01-04',
  blocos: [
    { id: padrao, nome: 'Acumulação', objetivo: 'hipertrofia', semanas: 4, regra: 'dupla' },
    { id: null, nome: 'Deload', objetivo: 'deload', semanas: 1, regra: 'deload' },
  ],
});

describe('salvarEstrutura', () => {
  it('atualiza o bloco existente, cria o novo e marca tudo para sincronizar', async () => {
    const plano = await repo.salvarEstrutura(cicloDe());

    expect(plano).toEqual({
      id: 'plano-padrao', nome: 'Hipertrofia verão', dataInicio: '2027-01-04', blocoAplicadoId: 'bloco-padrao',
      blocos: [
        { id: 'bloco-padrao', nome: 'Acumulação', ordem: 1, objetivo: 'hipertrofia', semanas: 4, regra: 'dupla' },
        { id: 'novo-1', nome: 'Deload', ordem: 2, objetivo: 'deload', semanas: 1, regra: 'deload' },
      ],
    });
    await expect(db.getAll('SELECT id, dirty FROM plano_blocos ORDER BY ordem'))
      .resolves.toEqual([{ id: 'bloco-padrao', dirty: 1 }, { id: 'novo-1', dirty: 1 }]);
    await expect(db.getFirst('SELECT dirty FROM planos')).resolves.toEqual({ dirty: 1 });
  });

  it('reordena pela posição na lista', async () => {
    await repo.salvarEstrutura(cicloDe());
    const invertido = cicloDe();
    invertido.blocos = [{ ...invertido.blocos[1], id: 'novo-1' }, invertido.blocos[0]];
    const plano = await repo.salvarEstrutura(invertido);
    expect(plano.blocos.map((b) => [b.id, b.ordem])).toEqual([['novo-1', 1], ['bloco-padrao', 2]]);
  });

  it('bloco que saiu da lista é apagado (tombstone) e perde a semana guardada', async () => {
    await repo.salvarEstrutura(cicloDe());
    await repo.setDiaDoBloco('novo-1', 'seg', 'tr-a');

    const plano = await repo.salvarEstrutura({ ...cicloDe(), blocos: [cicloDe().blocos[0]] });

    expect(plano.blocos.map((b) => b.id)).toEqual(['bloco-padrao']);
    await expect(db.getFirst("SELECT deleted_at, dirty FROM plano_blocos WHERE id = 'novo-1'")).resolves.toEqual({ deleted_at: T, dirty: 1 });
    await expect(db.getAll("SELECT 1 FROM plano_bloco_dias WHERE bloco_id = 'novo-1'")).resolves.toEqual([]);
  });

  it('se o bloco em uso saiu, o plano fica sem bloco aplicado e a semana em uso não é perdida', async () => {
    await semanal.setDia('seg', 'tr-a');
    const plano = await repo.salvarEstrutura({
      nome: 'Novo', dataInicio: '2027-01-04',
      blocos: [{ id: null, nome: 'Força', objetivo: 'forca', semanas: 8, regra: 'linear' }],
    });
    expect(plano.blocoAplicadoId).toBeNull();
    await expect(semanal.getPlano()).resolves.toMatchObject({ seg: 'tr-a' });
  });

  it('id desconhecido é tratado como bloco novo, nunca reaproveitado', async () => {
    const plano = await repo.salvarEstrutura({ ...cicloDe(), blocos: [{ ...cicloDe().blocos[0], id: 'de-outro-plano' }] });
    expect(plano.blocos.map((b) => b.id)).toEqual(['novo-1']);
  });

  it('estrutura inválida não grava nada', async () => {
    await expect(repo.salvarEstrutura({ nome: 'x', dataInicio: null, blocos: [] }))
      .rejects.toBeInstanceOf(EstruturaPlanoInvalidaError);
    await expect(repo.salvarEstrutura({ ...cicloDe(), blocos: [{ ...cicloDe().blocos[0], semanas: 0 }] }))
      .rejects.toMatchObject({ motivo: 'duracao' });
    await expect(db.getFirst('SELECT nome, dirty FROM planos')).resolves.toEqual({ nome: 'Meu plano', dirty: 0 });
  });
});

describe('setDiaDoBloco', () => {
  it('grava a semana modelo de um bloco fora de uso', async () => {
    await repo.salvarEstrutura(cicloDe());
    await expect(repo.setDiaDoBloco('novo-1', 'ter', 'tr-b')).resolves.toBe(true);
    await expect(repo.setDiaDoBloco('novo-1', 'ter', 'tr-a')).resolves.toBe(true);
    await expect(repo.getSemanaDoBloco('novo-1')).resolves.toMatchObject({ ter: 'tr-a', seg: null });
    await expect(repo.setDiaDoBloco('novo-1', 'ter', null)).resolves.toBe(true);
    await expect(repo.getSemanaDoBloco('novo-1')).resolves.toMatchObject({ ter: null });
  });

  it('recusa o bloco em uso, bloco inexistente e dia inválido', async () => {
    await repo.salvarEstrutura(cicloDe());
    await expect(repo.setDiaDoBloco('bloco-padrao', 'seg', 'tr-a')).resolves.toBe(false);
    await expect(repo.setDiaDoBloco('nao-existe', 'seg', 'tr-a')).resolves.toBe(false);
    await expect(repo.setDiaDoBloco('novo-1', 'feriado' as never, 'tr-a')).resolves.toBe(false);
    await expect(semanal.getPlano()).resolves.toMatchObject({ seg: null });
  });
});

describe('SetDiaDoBlocoUseCase', () => {
  it('no bloco em uso muda o Plano da Semana; nos outros, só a semana guardada', async () => {
    await repo.salvarEstrutura(cicloDe());
    const useCase = new SetDiaDoBlocoUseCase(repo, semanal);

    await useCase.execute('bloco-padrao', 'seg', 'tr-a');
    await useCase.execute('novo-1', 'seg', 'tr-b');
    await useCase.execute('novo-1', 'ter', '  ');

    await expect(semanal.getPlano()).resolves.toMatchObject({ seg: 'tr-a' });
    await expect(repo.getSemanaDoBloco('novo-1')).resolves.toMatchObject({ seg: 'tr-b', ter: null });
  });
});

describe('SalvarPlanoUseCase', () => {
  it('plano com duração e sem data começa hoje', async () => {
    const { plano, posicao } = await new SalvarPlanoUseCase(repo).execute({ ...cicloDe(), dataInicio: null }, dia(2027, 3, 10));
    expect(plano.dataInicio).toBe('2027-03-10');
    expect(posicao).toMatchObject({ semanaNoPlano: 1, indiceBloco: 0 });
  });

  it('plano de um bloco sem fim continua sem data', async () => {
    const { plano } = await new SalvarPlanoUseCase(repo).execute(
      { nome: 'Livre', dataInicio: null, blocos: [{ id: 'bloco-padrao', nome: 'Bloco 1', objetivo: 'livre', semanas: null, regra: 'livre' }] },
      dia(2027, 3, 10),
    );
    expect(plano.dataInicio).toBeNull();
  });

  it('ao salvar, já põe em uso a semana do bloco de hoje', async () => {
    await semanal.setDia('seg', 'tr-a');
    await repo.salvarEstrutura(cicloDe());
    await repo.setDiaDoBloco('novo-1', 'qua', 'tr-b');

    // Hoje já é a semana 5: o Deload.
    const { plano, posicao } = await new SalvarPlanoUseCase(repo).execute({
      ...cicloDe(), blocos: [cicloDe().blocos[0], { ...cicloDe().blocos[1], id: 'novo-1' }],
    }, dia(2027, 2, 3));

    expect(posicao?.bloco.id).toBe('novo-1');
    expect(plano.blocoAplicadoId).toBe('novo-1');
    await expect(semanal.getPlano()).resolves.toMatchObject({ seg: null, qua: 'tr-b' });
    await expect(repo.getSemanaDoBloco('bloco-padrao')).resolves.toMatchObject({ seg: 'tr-a' });
  });

  it('se o bloco em uso foi removido, aplica o bloco de hoje do plano novo', async () => {
    const { plano } = await new SalvarPlanoUseCase(repo).execute({
      nome: 'Novo', dataInicio: '2027-01-04',
      blocos: [{ id: null, nome: 'Força', objetivo: 'forca', semanas: 8, regra: 'linear' }],
    }, dia(2027, 1, 5));
    expect(plano.blocoAplicadoId).toBe('novo-1');
    await expect(db.getFirst('SELECT bloco_aplicado_id FROM planos')).resolves.toEqual({ bloco_aplicado_id: 'novo-1' });
  });
});
