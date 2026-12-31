import type { PlanoPrescritoRecebido } from '@academia/contracts';
import { beforeEach, describe, expect, it } from 'vitest';

import { PlanoGuardadoIndisponivelError, PlanosPrescritos } from '../../application/plano/PlanosPrescritos';
import { AplicarBlocoDoDiaUseCase } from '../../application/plano/use-cases/AplicarBlocoDoDiaUseCase';
import { createTestDatabase } from '../../test/db-setup';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { SQLitePlanoRepository } from './SQLitePlanoRepository';
import { SQLitePlanoSemanalRepository } from './SQLitePlanoSemanalRepository';
import { SQLitePlanosPrescritosLocais } from './SQLitePlanosPrescritosLocais';
import { SQLitePlanoSyncRepository } from './SQLitePlanoSyncRepository';

const T = '2026-12-29T10:00:00.000Z';
const CONTA = 'aluno';
const DIAS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'] as const;
const semana = (fichas: Partial<Record<typeof DIAS[number], string>> = {}) =>
  DIAS.map((dia) => ({ dia, prescricaoId: fichas[dia] ?? null, nome: fichas[dia] ? `Ficha ${fichas[dia]}` : null }));
const publicado = (over: Partial<PlanoPrescritoRecebido> = {}): PlanoPrescritoRecebido => ({
  id: 'prescrito-1', vinculoId: 'v', nomePersonal: 'Marina', versao: 1, publicadoEm: T, nome: 'Ciclo de verão',
  blocos: [
    { nome: 'Acumulação', objetivo: 'hipertrofia', semanas: 2, regra: 'dupla', dias: semana({ seg: 'f-a', qui: 'f-b' }) },
    { nome: 'Deload', objetivo: 'deload', semanas: 1, regra: 'deload', dias: semana({ seg: 'f-c' }) },
  ],
  ...over,
});

let db: SQLiteDatabaseClient;
let conta: string | null;
let hoje: Date;
let relogio: number;
let avisos: string[];
let plano: SQLitePlanoRepository;
let semanal: SQLitePlanoSemanalRepository;
let locais: SQLitePlanosPrescritosLocais;
let planos: PlanosPrescritos;
let recebidos: PlanoPrescritoRecebido[];

/** Dia local do calendário, ao meio-dia: o plano anda por datas locais. */
const dia = (iso: string) => { const [a, m, d] = iso.split('-').map(Number); return new Date(a, m - 1, d, 12); };
const conectados = async () => Object.fromEntries(Object.entries(await semanal.getDiasConectados()).map(([d, v]) => [d, v.prescricaoId]));
const treinosDaSemana = async () => Object.fromEntries(Object.entries(await semanal.getPlano()).filter(([, id]) => id));
const blocoEmUso = async () => { const ativo = await plano.getAtivo(); return ativo?.blocos.find((b) => b.id === ativo.blocoAplicadoId)?.nome ?? null; };

beforeEach(async () => {
  db = createTestDatabase();
  conta = CONTA;
  hoje = dia('2027-01-04');
  relogio = Date.parse(T);
  avisos = [];
  recebidos = [publicado()];
  const agora = () => new Date(relogio += 1000).toISOString();
  plano = new SQLitePlanoRepository(db, agora);
  semanal = new SQLitePlanoSemanalRepository(db, () => conta, agora);
  locais = new SQLitePlanosPrescritosLocais(db, agora);
  planos = new PlanosPrescritos(() => conta, () => ({ planosRecebidos: async () => recebidos }), locais,
    { execute: () => new AplicarBlocoDoDiaUseCase(plano).execute(hoje) }, (contaId) => { avisos.push(contaId); }, () => hoje);
  await db.run('INSERT INTO treinos (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)', ['tr-a', 'Treino A', T, T]);
  await db.run('INSERT INTO treinos (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)', ['tr-b', 'Treino B', T, T]);
});

describe('usar o plano do personal', () => {
  it('vira o plano ativo, começa na data escolhida e carrega as fichas do bloco de hoje', async () => {
    await planos.usar(publicado(), '2027-01-04');
    const ativo = await plano.getAtivo();
    expect(ativo).toMatchObject({ nome: 'Ciclo de verão', dataInicio: '2027-01-04' });
    expect(ativo?.blocos.map(({ nome, objetivo, semanas, regra }) => [nome, objetivo, semanas, regra]))
      .toEqual([['Acumulação', 'hipertrofia', 2, 'dupla'], ['Deload', 'deload', 1, 'deload']]);
    expect(await blocoEmUso()).toBe('Acumulação');
    expect(await conectados()).toEqual({ seg: 'f-a', qui: 'f-b' });
    expect(await treinosDaSemana()).toEqual({});
    expect(avisos).toEqual([CONTA]);
    await expect(locais.doPersonal(CONTA)).resolves.toEqual([{ planoId: 'prescrito:aluno:prescrito-1', prescritoId: 'prescrito-1', versao: 1, versaoDosBlocos: 1, ativo: true }]);
  });

  it('o plano que estava em uso fica guardado com a semana dele, e pode voltar', async () => {
    await semanal.setDia('ter', 'tr-a');
    await semanal.aplicarDia(CONTA, { dia: 'sex', prescricaoId: 'f-solta', nome: 'Ficha solta' });
    await planos.usar(publicado(), '2027-01-04');
    await expect(locais.guardados(CONTA)).resolves.toEqual([{ id: 'plano-padrao', nome: 'Meu plano', doPersonal: null }]);
    expect(await treinosDaSemana()).toEqual({});
    expect(await conectados()).toEqual({ seg: 'f-a', qui: 'f-b' });

    await planos.voltarPara('plano-padrao');
    expect((await plano.getAtivo())?.id).toBe('plano-padrao');
    expect(await treinosDaSemana()).toEqual({ ter: 'tr-a' });
    // A ficha que o aluno tinha ligado ao dia, fora de qualquer plano do personal, volta junto.
    expect(await conectados()).toEqual({ sex: 'f-solta' });
    await expect(locais.guardados(CONTA)).resolves.toEqual([expect.objectContaining({ nome: 'Ciclo de verão', doPersonal: 'Marina' })]);
    await expect(planos.recebidos()).resolves.toMatchObject({ planos: [{ situacao: 'guardado', planoLocalId: 'prescrito:aluno:prescrito-1' }], guardados: [] });

    // E o plano do personal, guardado, volta com as fichas dele.
    const guardado = (await locais.guardados(CONTA))[0].id;
    await planos.voltarPara(guardado);
    expect(await conectados()).toEqual({ seg: 'f-a', qui: 'f-b' });
    expect(await treinosDaSemana()).toEqual({});
    await expect(planos.recebidos()).resolves.toMatchObject({ planos: [{ situacao: 'em-uso' }] });
  });

  it('cada bloco tem as suas fichas: virar de bloco troca os dias, voltar restaura', async () => {
    await planos.usar(publicado(), '2027-01-04');
    hoje = dia('2027-01-18');
    await new AplicarBlocoDoDiaUseCase(plano).execute(hoje);
    expect(await blocoEmUso()).toBe('Deload');
    expect(await conectados()).toEqual({ seg: 'f-c' });

    hoje = dia('2027-01-05');
    await new AplicarBlocoDoDiaUseCase(plano).execute(hoje);
    expect(await blocoEmUso()).toBe('Acumulação');
    expect(await conectados()).toEqual({ seg: 'f-a', qui: 'f-b' });
  });

  it('o que o aluno muda na semana do bloco fica: treino próprio no lugar da ficha, e ficha trocada', async () => {
    await planos.usar(publicado(), '2027-01-04');
    await semanal.setDia('seg', 'tr-a');
    await semanal.aplicarDia(CONTA, { dia: 'qui', prescricaoId: 'f-z', nome: 'Ficha Z' });
    await new AplicarBlocoDoDiaUseCase(plano).execute(dia('2027-01-18'));
    expect(await treinosDaSemana()).toEqual({});
    await new AplicarBlocoDoDiaUseCase(plano).execute(dia('2027-01-05'));
    expect(await treinosDaSemana()).toEqual({ seg: 'tr-a' });
    expect(await conectados()).toEqual({ qui: 'f-z' });
  });

  it('escolher um treino próprio para um dia de um bloco que não está em uso tira a ficha desse dia', async () => {
    await planos.usar(publicado(), '2027-01-04');
    const deload = (await plano.getAtivo())!.blocos[1].id;
    await expect(plano.setDiaDoBloco(deload, 'seg', 'tr-b')).resolves.toBe(true);
    await new AplicarBlocoDoDiaUseCase(plano).execute(dia('2027-01-18'));
    expect(await treinosDaSemana()).toEqual({ seg: 'tr-b' });
    expect(await conectados()).toEqual({});
  });

  it('dia com ficha indisponível vira descanso', async () => {
    const comAviso = publicado({ blocos: [{ nome: 'Base', objetivo: 'livre', semanas: null, regra: 'livre',
      dias: [{ dia: 'seg', prescricaoId: 'f-a', nome: 'Ficha A', estadoRev: 3 }, { dia: 'ter', prescricaoId: 'f-x', nome: 'Antiga', indisponivel: true }] }] });
    await planos.usar(comAviso, '2027-01-04');
    expect(await conectados()).toEqual({ seg: 'f-a' });
    await expect(db.getFirst<{ estado_rev_aplicado: number }>(
      'SELECT estado_rev_aplicado FROM dias_plano_conectado WHERE conta_id = ? AND dia_semana = ?', [CONTA, 'seg'])).resolves.toEqual({ estado_rev_aplicado: 3 });
  });

  it('plano que só começa na segunda já mostra a semana do primeiro bloco', async () => {
    hoje = dia('2026-12-31');
    await planos.usar(publicado(), '2027-01-04');
    expect(await blocoEmUso()).toBe('Acumulação');
    expect(await conectados()).toEqual({ seg: 'f-a', qui: 'f-b' });
  });
});

describe('versão nova do plano do personal', () => {
  it('aparece como atualização e, aplicada, troca os blocos no lugar, mantendo a data de início', async () => {
    await planos.usar(publicado(), '2027-01-04');
    const antes = (await plano.getAtivo())!;
    const v2 = publicado({ versao: 2, nome: 'Ciclo de verão B', blocos: [{ nome: 'Força', objetivo: 'forca', semanas: null, regra: 'linear', dias: semana({ ter: 'f-d' }) }] });
    recebidos = [v2, publicado({ id: 'prescrito-2', nome: 'Outro' })];
    await expect(planos.recebidos()).resolves.toMatchObject({ planos: [{ id: 'prescrito-1', situacao: 'atualizacao' }, { id: 'prescrito-2', situacao: 'novo' }], guardados: [{ id: 'plano-padrao' }] });

    hoje = dia('2027-01-12');
    await planos.usar(v2, '2027-02-01');
    const depois = (await plano.getAtivo())!;
    expect(depois).toMatchObject({ id: antes.id, nome: 'Ciclo de verão B', dataInicio: '2027-01-04' });
    expect(depois.blocos.map((b) => b.nome)).toEqual(['Força']);
    expect(await blocoEmUso()).toBe('Força');
    expect(await conectados()).toEqual({ ter: 'f-d' });
    // Atualizar não cria plano guardado novo.
    await expect(locais.guardados(CONTA)).resolves.toHaveLength(1);
    await expect(planos.recebidos()).resolves.toMatchObject({ planos: [{ situacao: 'em-uso' }, { situacao: 'novo' }] });
  });

  it('usar outro plano do personal guarda o primeiro', async () => {
    await planos.usar(publicado(), '2027-01-04');
    await planos.usar(publicado({ id: 'prescrito-2', nome: 'Outro', blocos: [publicado().blocos[1]] }), '2027-01-04');
    expect((await plano.getAtivo())?.nome).toBe('Outro');
    expect(await conectados()).toEqual({ seg: 'f-c' });
    expect((await locais.guardados(CONTA)).map((p) => p.nome)).toEqual(['Ciclo de verão', 'Meu plano']);
  });
});

describe('o que não muda', () => {
  it('em plano do próprio aluno, virar de bloco não mexe nos dias ligados a fichas', async () => {
    await plano.salvarEstrutura({ nome: 'Meu plano', dataInicio: '2027-01-04', blocos: [
      { id: 'bloco-padrao', nome: 'A', objetivo: 'livre', semanas: 1, regra: 'livre' }, { id: null, nome: 'B', objetivo: 'livre', semanas: 1, regra: 'livre' },
    ] });
    await semanal.aplicarDia(CONTA, { dia: 'sex', prescricaoId: 'f-solta', nome: 'Ficha solta' });
    await new AplicarBlocoDoDiaUseCase(plano).execute(dia('2027-01-12'));
    expect(await blocoEmUso()).toBe('B');
    expect(await conectados()).toEqual({ sex: 'f-solta' });
  });

  it('o plano do personal é de quem o adotou: outra conta não o vê como "em uso"', async () => {
    await planos.usar(publicado(), '2027-01-04');
    await expect(locais.doPersonal('outra-conta')).resolves.toEqual([]);
    conta = 'outra-conta';
    await expect(planos.recebidos()).resolves.toMatchObject({ planos: [{ situacao: 'novo' }] });
  });

  it('sem conta nada é feito', async () => {
    conta = null;
    await expect(planos.usar(publicado(), '2027-01-04')).rejects.toThrow();
    await expect(planos.recebidos()).rejects.toThrow();
    expect((await plano.getAtivo())?.id).toBe('plano-padrao');
  });

  it('voltar para um plano que não está guardado é recusado sem trocar nada', async () => {
    await expect(planos.voltarPara('plano-padrao')).rejects.toBeInstanceOf(PlanoGuardadoIndisponivelError);
    await expect(planos.voltarPara('nao-existe')).rejects.toBeInstanceOf(PlanoGuardadoIndisponivelError);
    expect((await plano.getAtivo())?.id).toBe('plano-padrao');
    expect(avisos).toEqual([]);
  });

  it('a troca sobe para a conta: plano antigo inativo, plano novo ativo com os blocos', async () => {
    await planos.usar(publicado(), '2027-01-04');
    const { planos: linhas, planoBlocos } = await new SQLitePlanoSyncRepository(db, undefined, () => conta).getDirty();
    expect(linhas.map(({ nome, ativo }) => [nome, ativo]).sort()).toEqual([['Ciclo de verão', true], ['Meu plano', false]]);
    expect(planoBlocos.filter((b) => !b.deletedAt).map((b) => b.nome).sort()).toEqual(['Acumulação', 'Bloco 1', 'Deload']);
  });
});
