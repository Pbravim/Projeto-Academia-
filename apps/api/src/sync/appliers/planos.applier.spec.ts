import type { PlanoBlocoSyncRow, PlanoSyncRow } from '@academia/contracts';

import { applyPlanoBlocos, applyPlanos, mapPlano, mapPlanoBloco } from './planos.applier';
import type { ApplyCtx } from './types';

type Linha = Record<string, any>;

/** Tabela em memória com chave (userId, id), o bastante para o applier. */
function tabela() {
  const linhas = new Map<string, Linha>();
  const chave = (userId: string, id: string) => `${userId}|${id}`;
  return {
    linhas,
    findMany: jest.fn(async ({ where }: any) =>
      [...linhas.values()].filter((l) => l.userId === where.userId && (!where.id || where.id.in.includes(l.id)))),
    upsert: jest.fn(async ({ where, create, update }: any) => {
      const k = chave(where.userId_id.userId, where.userId_id.id);
      linhas.set(k, linhas.has(k) ? { ...linhas.get(k), ...update } : { ...create });
    }),
  };
}

function contexto(userId = 'u1') {
  const tx = { plano: tabela(), planoBloco: tabela() };
  const log = { warn: jest.fn() };
  const ctx = { tx, userId, now: new Date('2026-12-29T12:00:00.000Z'), log } as unknown as ApplyCtx;
  return { tx, log, ctx };
}

const T1 = '2026-12-29T10:00:00.000Z';
const T2 = '2026-12-29T11:00:00.000Z';
const plano = (over: Partial<PlanoSyncRow> = {}): PlanoSyncRow => ({
  id: 'plano-padrao', nome: 'Meu plano', dataInicio: null, ativo: true, createdAt: T1, updatedAt: T1, deletedAt: null, ...over,
});
const semana = { seg: 'tr-a', ter: null, qua: 'tr-b', qui: null, sex: null, sab: null, dom: null };
const bloco = (over: Partial<PlanoBlocoSyncRow> = {}): PlanoBlocoSyncRow => ({
  id: 'bloco-padrao', planoId: 'plano-padrao', ordem: 1, nome: 'Bloco 1', objetivo: 'livre', semanas: null,
  regra: 'livre', regraParams: null, semana, updatedAt: T1, deletedAt: null, ...over,
});

describe('applyPlanos', () => {
  it('grava o plano na conta de quem sincroniza', async () => {
    const { tx, ctx } = contexto();
    await applyPlanos(ctx, [plano({ dataInicio: '2026-12-28' })]);
    const salvo = tx.plano.linhas.get('u1|plano-padrao')!;
    expect(salvo).toMatchObject({ userId: 'u1', nome: 'Meu plano', dataInicio: '2026-12-28', ativo: true, createdAt: T1 });
    expect(salvo.serverUpdatedAt).toEqual(ctx.now);
  });

  it('o mesmo id em duas contas vira duas linhas: todo aparelho nasce com "plano-padrao"', async () => {
    const a = contexto('u1');
    await applyPlanos(a.ctx, [plano({ nome: 'Plano da Ana' })]);
    const b = { ...a.ctx, userId: 'u2' } as ApplyCtx;
    await applyPlanos(b, [plano({ nome: 'Plano do Beto' })]);
    expect(a.tx.plano.linhas.get('u1|plano-padrao')!.nome).toBe('Plano da Ana');
    expect(a.tx.plano.linhas.get('u2|plano-padrao')!.nome).toBe('Plano do Beto');
  });

  it('edição mais antiga perde para a que já está no servidor, mas a linha é reentregue', async () => {
    const { tx, ctx } = contexto();
    await applyPlanos(ctx, [plano({ nome: 'Novo', updatedAt: T2 })]);
    const depois = { ...ctx, now: new Date('2026-12-29T13:00:00.000Z') } as ApplyCtx;
    await applyPlanos(depois, [plano({ nome: 'Velho', updatedAt: T1 })]);
    const salvo = tx.plano.linhas.get('u1|plano-padrao')!;
    expect(salvo.nome).toBe('Novo');
    expect(salvo.updatedAt).toBe(T2);
    expect(salvo.serverUpdatedAt).toEqual(depois.now);
  });

  it('exclusão mais recente vence', async () => {
    const { tx, ctx } = contexto();
    await applyPlanos(ctx, [plano()]);
    await applyPlanos(ctx, [plano({ deletedAt: T2 })]);
    expect(tx.plano.linhas.get('u1|plano-padrao')!.deletedAt).toBe(T2);
  });

  it('lista vazia não consulta o banco', async () => {
    const { tx, ctx } = contexto();
    await applyPlanos(ctx, []);
    await applyPlanoBlocos(ctx, []);
    expect(tx.plano.findMany).not.toHaveBeenCalled();
    expect(tx.planoBloco.findMany).not.toHaveBeenCalled();
  });
});

describe('applyPlanoBlocos', () => {
  it('grava o bloco com a semana dos sete dias', async () => {
    const { tx, ctx } = contexto();
    await applyPlanos(ctx, [plano()]);
    await applyPlanoBlocos(ctx, [bloco({ objetivo: 'hipertrofia', semanas: 4, regra: 'dupla' })]);
    expect(tx.planoBloco.linhas.get('u1|bloco-padrao')).toMatchObject({
      userId: 'u1', planoId: 'plano-padrao', objetivo: 'hipertrofia', semanas: 4, regra: 'dupla', semana,
    });
  });

  it('dia que chega faltando ou vazio vira descanso', async () => {
    const { tx, ctx } = contexto();
    await applyPlanos(ctx, [plano()]);
    await applyPlanoBlocos(ctx, [bloco({ semana: { seg: 'tr-a', ter: '' } as never })]);
    expect(tx.planoBloco.linhas.get('u1|bloco-padrao')!.semana).toEqual({
      seg: 'tr-a', ter: null, qua: null, qui: null, sex: null, sab: null, dom: null,
    });
  });

  it('bloco de plano que não está na conta é pulado com aviso, sem derrubar o sync', async () => {
    const { tx, log, ctx } = contexto();
    await applyPlanos(ctx, [plano()]);
    await applyPlanoBlocos(ctx, [bloco({ id: 'orfao', planoId: 'plano-de-outro' }), bloco()]);
    expect(tx.planoBloco.linhas.has('u1|orfao')).toBe(false);
    expect(tx.planoBloco.linhas.has('u1|bloco-padrao')).toBe(true);
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('orfao'));
  });

  it('plano de outra conta com o mesmo id não serve de pai', async () => {
    const a = contexto('u1');
    await applyPlanos(a.ctx, [plano()]);
    const b = { ...a.ctx, userId: 'u2' } as ApplyCtx;
    await applyPlanoBlocos(b, [bloco()]);
    expect(a.tx.planoBloco.linhas.size).toBe(0);
  });

  it('semana mais antiga perde para a do servidor', async () => {
    const { tx, ctx } = contexto();
    await applyPlanos(ctx, [plano()]);
    await applyPlanoBlocos(ctx, [bloco({ updatedAt: T2 })]);
    await applyPlanoBlocos(ctx, [bloco({ updatedAt: T1, semana: { ...semana, seg: null } })]);
    expect(tx.planoBloco.linhas.get('u1|bloco-padrao')!.semana.seg).toBe('tr-a');
  });
});

describe('mapPlano / mapPlanoBloco', () => {
  it('devolvem o formato do contrato, sem campos do servidor', () => {
    expect(mapPlano({ userId: 'u1', id: 'p', nome: 'N', dataInicio: null, ativo: true, createdAt: T1, updatedAt: T1, deletedAt: null, serverUpdatedAt: new Date() }))
      .toEqual({ id: 'p', nome: 'N', dataInicio: null, ativo: true, createdAt: T1, updatedAt: T1, deletedAt: null });
    expect(mapPlanoBloco({ userId: 'u1', ...bloco(), serverUpdatedAt: new Date() })).toEqual(bloco());
  });
});
