import type { PlanoBlocoSyncRow, PlanoPrescritoRecebido, PlanoSyncRow } from '@academia/contracts';
import { beforeEach, describe, expect, it } from 'vitest';

import { PlanosPrescritos } from '../../application/plano/PlanosPrescritos';
import { AplicarBlocoDoDiaUseCase } from '../../application/plano/use-cases/AplicarBlocoDoDiaUseCase';
import { createTestDatabase } from '../../test/db-setup';
import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

import { SQLitePlanoRepository } from './SQLitePlanoRepository';
import { SQLitePlanoSemanalRepository } from './SQLitePlanoSemanalRepository';
import { idDoPlanoLocal, SQLitePlanosPrescritosLocais } from './SQLitePlanosPrescritosLocais';
import { SQLitePlanoSyncRepository } from './SQLitePlanoSyncRepository';

const T = '2026-12-29T10:00:00.000Z';
const DEPOIS = '2027-06-01T10:00:00.000Z';
const DIAS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'] as const;
const semana = (fichas: Partial<Record<typeof DIAS[number], string>> = {}) =>
  DIAS.map((dia) => ({ dia, prescricaoId: fichas[dia] ?? null, nome: fichas[dia] ? `Ficha ${fichas[dia]}` : null }));
const publicado = (over: Partial<PlanoPrescritoRecebido> = {}): PlanoPrescritoRecebido => ({
  id: 'p1', vinculoId: 'v', nomePersonal: 'Marina', versao: 1, publicadoEm: T, nome: 'Ciclo de verão',
  blocos: [
    { nome: 'Acumulação', objetivo: 'hipertrofia', semanas: 2, regra: 'dupla', dias: semana({ seg: 'f-a', qui: 'f-b' }) },
    { nome: 'Deload', objetivo: 'deload', semanas: 1, regra: 'deload', dias: semana({ seg: 'f-c' }) },
  ],
  ...over,
});
const linha = (id: string, ativo: boolean, updatedAt = DEPOIS, nome = id): PlanoSyncRow =>
  ({ id, nome, dataInicio: '2027-01-04', ativo, createdAt: T, updatedAt, deletedAt: null });

let db: SQLiteDatabaseClient;
let conta: string | null;
let hoje: Date;
let relogio: number;
let avisos: string[];
let falhaNoBloco: boolean;
let plano: SQLitePlanoRepository;
let semanal: SQLitePlanoSemanalRepository;
let locais: SQLitePlanosPrescritosLocais;
let planos: PlanosPrescritos;
let sync: SQLitePlanoSyncRepository;
let recebidos: PlanoPrescritoRecebido[];

const dia = (iso: string) => { const [a, m, d] = iso.split('-').map(Number); return new Date(a, m - 1, d, 12); };
const blocoDoDia = () => new AplicarBlocoDoDiaUseCase(plano).execute(hoje);
const conectados = async () => Object.fromEntries(Object.entries(await semanal.getDiasConectados()).map(([d, v]) => [d, v.prescricaoId]));
const treinosDaSemana = async () => Object.fromEntries(Object.entries(await semanal.getPlano()).filter(([, id]) => id));
const ativos = async () => (await db.getAll<{ id: string }>('SELECT id FROM planos WHERE ativo = 1 AND deleted_at IS NULL ORDER BY id')).map((p) => p.id);
const sujo = async (id: string) => (await db.getFirst<{ dirty: number }>('SELECT dirty FROM planos WHERE id = ?', [id]))?.dirty;

beforeEach(async () => {
  db = createTestDatabase();
  conta = 'aluno';
  hoje = dia('2027-01-04');
  relogio = Date.parse(T);
  avisos = [];
  falhaNoBloco = false;
  recebidos = [publicado()];
  const agora = () => new Date(relogio += 1000).toISOString();
  plano = new SQLitePlanoRepository(db, agora);
  semanal = new SQLitePlanoSemanalRepository(db, () => conta, agora);
  locais = new SQLitePlanosPrescritosLocais(db, agora);
  sync = new SQLitePlanoSyncRepository(db, agora, () => conta);
  planos = new PlanosPrescritos(() => conta, () => ({ planosRecebidos: async () => recebidos }), locais,
    { execute: async () => { if (falhaNoBloco) throw new Error('disco'); return blocoDoDia(); } }, (contaId) => { avisos.push(contaId); }, () => hoje);
  await db.run('INSERT INTO treinos (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)', ['tr-a', 'Treino A', T, T]);
});

const semanaDeTreinos = (over: Partial<Record<typeof DIAS[number], string>> = {}) =>
  ({ seg: null, ter: null, qua: null, qui: null, sex: null, sab: null, dom: null, ...over });
const bloco = (id: string, planoId: string, over: Partial<PlanoBlocoSyncRow> = {}): PlanoBlocoSyncRow => ({
  id, planoId, ordem: 1, nome: id, objetivo: 'livre', semanas: null, regra: 'livre', regraParams: null,
  semana: semanaDeTreinos(), updatedAt: DEPOIS, deletedAt: null, ...over,
});

describe('sincronização com mais de um plano', () => {
  it('dois planos ativos na conta: vale o alterado por último, o outro fica guardado', async () => {
    await planos.usar(publicado(), '2027-01-04');
    await semanal.setDia('qua', 'tr-a');
    await db.run('UPDATE planos SET dirty = 0');
    // O plano antigo chega ativo, mas com data anterior à da adoção: o plano do personal continua.
    await sync.applyServerRows([linha('plano-padrao', true, T)], []);
    expect(await ativos()).toEqual([idDoPlanoLocal('aluno', 'p1')]);
    expect(await sujo('plano-padrao')).toBe(1);
    await blocoDoDia();
    expect(await conectados()).toEqual({ seg: 'f-a', qui: 'f-b' });
    expect(await treinosDaSemana()).toEqual({ qua: 'tr-a' });

    // Agora ele chega ativo e mais novo (o aluno voltou a usá-lo noutro aparelho): a troca vale aqui também.
    await db.run('UPDATE planos SET dirty = 0');
    await sync.applyServerRows([linha('plano-padrao', true, DEPOIS)], []);
    expect(await ativos()).toEqual(['plano-padrao']);
    await planos.voltarPara(idDoPlanoLocal('aluno', 'p1'));
    expect(await conectados()).toEqual({ seg: 'f-a', qui: 'f-b' });
    expect(await treinosDaSemana()).toEqual({ qua: 'tr-a' });
  });

  it('outro aparelho trocou de plano: a semana em uso é guardada no plano que sai e volta com ele', async () => {
    await planos.usar(publicado(), '2027-01-04');
    await semanal.setDia('qua', 'tr-a');
    const p1 = idDoPlanoLocal('aluno', 'p1');
    await sync.applyServerRows([linha(p1, false), linha('plano-padrao', true)], []);
    expect(await ativos()).toEqual(['plano-padrao']);
    await blocoDoDia();
    expect(await conectados()).toEqual({});
    expect(await treinosDaSemana()).toEqual({});
    await expect(planos.recebidos()).resolves.toMatchObject({ planos: [{ situacao: 'guardado', planoLocalId: p1 }] });

    await planos.voltarPara(p1);
    expect(await conectados()).toEqual({ seg: 'f-a', qui: 'f-b' });
    expect(await treinosDaSemana()).toEqual({ qua: 'tr-a' });
  });

  it('a troca que chega não sobrescreve na conta a semana do plano que sai', async () => {
    // Aparelho novo: o plano padrão está em uso e vazio; a conta traz o plano do personal ativo e a semana real do plano padrão.
    await db.run('UPDATE planos SET dirty = 0');
    await db.run('UPDATE plano_blocos SET dirty = 0');
    const p1 = idDoPlanoLocal('aluno', 'p1');
    await sync.applyServerRows(
      [linha('plano-padrao', false), linha(p1, true, DEPOIS, 'Ciclo de verão')],
      [bloco('bloco-padrao', 'plano-padrao', { semana: semanaDeTreinos({ ter: 'tr-a' }) }), bloco(`${p1}:v1:1`, p1)],
    );
    expect(await ativos()).toEqual([p1]);
    // Nada do plano padrão fica por subir: a semana vazia daqui não vai por cima da que está na conta.
    const { planoBlocos } = await sync.getDirty();
    expect(planoBlocos.map((b) => b.id)).toEqual([]);
    await planos.voltarPara('plano-padrao');
    expect(await treinosDaSemana()).toEqual({ ter: 'tr-a' });
  });

  it('a conta desativou o plano em uso sem trazer outro: ele continua em uso', async () => {
    await sync.applyServerRows([linha('plano-padrao', false)], []);
    expect(await ativos()).toEqual(['plano-padrao']);
    expect(await sujo('plano-padrao')).toBe(1);
  });

  it('quem nunca trocou de plano: a linha do plano padrão chega e nada muda', async () => {
    await semanal.setDia('ter', 'tr-a');
    await semanal.aplicarDia('aluno', { dia: 'sex', prescricaoId: 'f-solta', nome: 'Ficha solta' });
    await db.run('UPDATE planos SET dirty = 0');
    await sync.applyServerRows([linha('plano-padrao', true, DEPOIS, 'Meu plano')], []);
    expect((await plano.getAtivo())?.blocoAplicadoId).toBe('bloco-padrao');
    expect(await treinosDaSemana()).toEqual({ ter: 'tr-a' });
    expect(await conectados()).toEqual({ sex: 'f-solta' });
    expect(await sujo('plano-padrao')).toBe(0);
  });

  it('plano do personal de outra conta em uso cede a vez ao plano ativo da conta que entrou, sem subir para ela', async () => {
    await planos.usar(publicado(), '2027-01-04');
    const p1 = idDoPlanoLocal('aluno', 'p1');
    await db.run('UPDATE planos SET dirty = 0');
    conta = 'outra';
    const q1 = idDoPlanoLocal('outra', 'q1');
    // O plano da conta que entrou é mais antigo que o da outra: ainda assim é ele que vale para ela.
    await sync.applyServerRows([linha(q1, true, T, 'Plano da outra')], []);
    expect(await ativos()).toEqual([q1]);
    expect(await sujo(p1)).toBe(0);
    expect(await sujo(q1)).toBe(0);
  });
});

describe('segundo aparelho da conta', () => {
  const p1 = idDoPlanoLocal('aluno', 'p1');
  const chegaPelaConta = () => sync.applyServerRows(
    [linha('plano-padrao', false), linha(p1, true, DEPOIS, 'Ciclo de verão')],
    [bloco('bloco-padrao', 'plano-padrao'),
      bloco(`${p1}:v1:1`, p1, { nome: 'Acumulação', semanas: 2, semana: semanaDeTreinos({ qui: 'tr-a' }) }),
      bloco(`${p1}:v1:2`, p1, { ordem: 2, nome: 'Deload', semanas: 1 })],
  );

  it('o plano chega pela conta sem as fichas: carregar as fichas completa no lugar, sem mexer em blocos nem treinos', async () => {
    await chegaPelaConta();
    expect(await ativos()).toEqual([p1]);
    await expect(planos.recebidos()).resolves.toMatchObject({ planos: [{ situacao: 'sem-fichas' }], guardados: [{ id: 'plano-padrao' }] });
    await blocoDoDia();
    expect(await conectados()).toEqual({});
    await db.run('UPDATE planos SET dirty = 0');
    await db.run('UPDATE plano_blocos SET dirty = 0');

    await planos.carregarFichas(publicado());
    expect(await plano.getAtivo()).toMatchObject({ id: p1, dataInicio: '2027-01-04' });
    // Quinta já tinha um treino do aluno: a ficha do personal não entra por cima.
    expect(await conectados()).toEqual({ seg: 'f-a' });
    expect(await treinosDaSemana()).toEqual({ qui: 'tr-a' });
    await expect(db.getAll('SELECT id FROM planos')).resolves.toHaveLength(2);
    await expect(db.getAll('SELECT id FROM plano_blocos WHERE plano_id = ? AND deleted_at IS NULL', [p1])).resolves.toHaveLength(2);
    // Nenhum bloco é marcado para subir: o outro aparelho não perde nada.
    expect((await sync.getDirty()).planoBlocos).toEqual([]);
    await expect(planos.recebidos()).resolves.toMatchObject({ planos: [{ situacao: 'em-uso' }] });
  });

  it('adotar aqui o plano que outro aparelho já adotou usa os mesmos blocos', async () => {
    await planos.usar(publicado(), '2027-01-04');
    const ids = (await plano.getAtivo())!.blocos.map((b) => b.id);
    expect(ids).toEqual([`${p1}:v1:1`, `${p1}:v1:2`]);
  });

  it('versão nova aplicada noutro aparelho: os blocos chegam pela conta e aqui só faltam as fichas', async () => {
    await planos.usar(publicado(), '2027-01-04');
    await db.run('UPDATE planos SET dirty = 0');
    await db.run('UPDATE plano_blocos SET dirty = 0');
    await sync.applyServerRows([], [
      bloco(`${p1}:v1:1`, p1, { deletedAt: DEPOIS }), bloco(`${p1}:v1:2`, p1, { deletedAt: DEPOIS }),
      bloco(`${p1}:v2:1`, p1, { nome: 'Força' }),
    ]);
    const v2 = publicado({ versao: 2, blocos: [{ nome: 'Força', objetivo: 'forca', semanas: null, regra: 'linear', dias: semana({ ter: 'f-d' }) }] });
    recebidos = [v2];
    await expect(planos.recebidos()).resolves.toMatchObject({ planos: [{ situacao: 'sem-fichas' }] });
    await planos.carregarFichas(v2);
    expect(await conectados()).toEqual({ ter: 'f-d' });
    await expect(planos.recebidos()).resolves.toMatchObject({ planos: [{ situacao: 'em-uso' }] });
  });
});

describe('o que sobe e o que chega', () => {
  it('no app, virar de bloco não marca o plano como alterado', async () => {
    const doApp = new SQLitePlanoRepository(db, () => DEPOIS, undefined, false);
    await planos.usar(publicado(), '2027-01-04');
    const p1 = idDoPlanoLocal('aluno', 'p1');
    await db.run('UPDATE planos SET dirty = 0');
    const antes = await db.getFirst<{ updated_at: string }>('SELECT updated_at FROM planos WHERE id = ?', [p1]);
    await expect(doApp.aplicarBloco(`${p1}:v1:2`)).resolves.toBe(true);
    expect(await sujo(p1)).toBe(0);
    await expect(db.getFirst('SELECT updated_at FROM planos WHERE id = ?', [p1])).resolves.toEqual(antes);
    expect(await conectados()).toEqual({ seg: 'f-c' });
  });

  it('plano do personal de outra conta não sobe para a conta atual, nem os blocos dele', async () => {
    await planos.usar(publicado(), '2027-01-04');
    conta = 'outra';
    const { planos: linhas, planoBlocos } = await sync.getDirty();
    expect(linhas.map((p) => p.id)).toEqual(['plano-padrao']);
    expect(planoBlocos.every((b) => b.planoId === 'plano-padrao')).toBe(true);
  });

  it('treino próprio posto num dia noutro aparelho toma o lugar da ficha do personal aqui', async () => {
    await planos.usar(publicado(), '2027-01-04');
    const p1 = idDoPlanoLocal('aluno', 'p1');
    await db.run('UPDATE plano_blocos SET dirty = 0');
    await sync.applyServerRows([], [
      bloco(`${p1}:v1:1`, p1, { nome: 'Acumulação', semanas: 2, semana: semanaDeTreinos({ seg: 'tr-a' }) }),
      bloco(`${p1}:v1:2`, p1, { ordem: 2, nome: 'Deload', semanas: 1, semana: semanaDeTreinos({ seg: 'tr-a' }) }),
    ]);
    expect(await conectados()).toEqual({ qui: 'f-b' });
    expect(await treinosDaSemana()).toEqual({ seg: 'tr-a' });
    await expect(locais.diasComFicha('aluno', `${p1}:v1:2`)).resolves.toEqual([]);
  });
});

describe('plano guardado', () => {
  it('usar de novo um plano do personal guardado não cria outro: reaproveita o mesmo, com a data nova', async () => {
    await planos.usar(publicado(), '2027-01-04');
    await planos.voltarPara('plano-padrao');
    await planos.usar(publicado(), '2027-02-01');
    await expect(db.getAll('SELECT id FROM planos')).resolves.toHaveLength(2);
    expect(await plano.getAtivo()).toMatchObject({ id: idDoPlanoLocal('aluno', 'p1'), dataInicio: '2027-02-01' });
    hoje = dia('2027-02-01');
    await blocoDoDia();
    expect(await conectados()).toEqual({ seg: 'f-a', qui: 'f-b' });
  });

  it('plano próprio de vários blocos: a ficha ligada a um dia volta mesmo se o bloco de hoje for outro', async () => {
    await plano.salvarEstrutura({ nome: 'Meu plano', dataInicio: '2027-01-04', blocos: [
      { id: 'bloco-padrao', nome: 'A', objetivo: 'livre', semanas: 1, regra: 'livre' }, { id: null, nome: 'B', objetivo: 'livre', semanas: 1, regra: 'livre' },
    ] });
    await semanal.aplicarDia('aluno', { dia: 'sex', prescricaoId: 'f-solta', nome: 'Ficha solta' });
    await planos.usar(publicado(), '2027-01-04');
    hoje = dia('2027-01-12');
    await planos.voltarPara('plano-padrao');
    const ativo = await plano.getAtivo();
    expect(ativo?.blocos.find((b) => b.id === ativo.blocoAplicadoId)?.nome).toBe('B');
    expect(await conectados()).toEqual({ sex: 'f-solta' });
  });

  it('descanso no editor não tira a ficha guardada do dia; treino próprio tira', async () => {
    await planos.usar(publicado(), '2027-01-04');
    const deload = (await plano.getAtivo())!.blocos[1].id;
    await plano.setDiaDoBloco(deload, 'seg', null);
    await expect(locais.diasComFicha('aluno', deload)).resolves.toEqual(['seg']);
    await plano.setDiaDoBloco(deload, 'seg', 'tr-a');
    await expect(locais.diasComFicha('aluno', deload)).resolves.toEqual([]);
  });
});

describe('duas contas no mesmo aparelho', () => {
  it('sair de um plano guarda as fichas de todas as contas do aparelho, e cada uma recebe as suas de volta', async () => {
    await semanal.aplicarDia('aluno', { dia: 'sex', prescricaoId: 'f-aluno', nome: 'Ficha do aluno' });
    conta = 'outra';
    await semanal.aplicarDia('outra', { dia: 'sex', prescricaoId: 'f-outra', nome: 'Ficha da outra' });
    conta = 'aluno';
    await planos.usar(publicado(), '2027-01-04');
    conta = 'outra';
    expect(await conectados()).toEqual({});
    conta = 'aluno';
    await planos.voltarPara('plano-padrao');
    expect(await conectados()).toEqual({ sex: 'f-aluno' });
    conta = 'outra';
    expect(await conectados()).toEqual({ sex: 'f-outra' });
  });

  it('cada uma recupera as suas fichas, e não vê nem reativa o plano do personal da outra', async () => {
    await planos.usar(publicado(), '2027-01-04');
    const p1 = idDoPlanoLocal('aluno', 'p1');
    await db.run('UPDATE planos SET dirty = 0');

    conta = 'outra';
    const q = publicado({ id: 'q1', nome: 'Plano da outra', blocos: [{ nome: 'Único', objetivo: 'livre', semanas: null, regra: 'livre', dias: semana({ ter: 'f-q' }) }] });
    // O plano próprio é do aparelho; o plano do personal da primeira conta não aparece para a segunda.
    expect((await locais.guardados('outra')).map((p) => p.id)).toEqual(['plano-padrao']);
    await expect(planos.voltarPara(p1)).rejects.toThrow();
    await planos.usar(q, '2027-01-04');
    expect(await conectados()).toEqual({ ter: 'f-q' });
    // O plano da primeira conta saiu de uso sem ser marcado para subir na conta de quem entrou.
    expect(await sujo(p1)).toBe(0);
    expect((await locais.guardados('outra')).map((p) => p.id)).toEqual(['plano-padrao']);

    conta = 'aluno';
    await planos.voltarPara(p1);
    expect(await conectados()).toEqual({ seg: 'f-a', qui: 'f-b' });
    conta = 'outra';
    expect(await conectados()).toEqual({});
  });
});

describe('falha depois da troca gravada', () => {
  it('o plano já trocou: a ação conclui e quem mostra o plano é avisado', async () => {
    falhaNoBloco = true;
    await expect(planos.usar(publicado(), '2027-01-04')).resolves.toBeUndefined();
    expect(avisos).toEqual(['aluno']);
    expect((await plano.getAtivo())?.nome).toBe('Ciclo de verão');
    falhaNoBloco = false;
    await blocoDoDia();
    expect(await conectados()).toEqual({ seg: 'f-a', qui: 'f-b' });
  });
});
