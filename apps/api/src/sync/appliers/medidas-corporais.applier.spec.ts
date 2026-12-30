import { applyMedidasCorporais, mapMedidaCorporal } from './medidas-corporais.applier';

const T1 = '2026-12-30T10:00:00.000Z';
const T2 = '2026-12-30T11:00:00.000Z';
const agora = new Date('2026-12-30T12:00:00.000Z');

const linha = (over = {}) => ({
  id: 'm1', dataRegistro: T1, valores: { 'circ.cintura': 82.5, 'dobra.triceps': 12 },
  observacao: null, createdAt: T1, updatedAt: T1, deletedAt: null, ...over,
});

function contexto(noBanco: any[] = []) {
  const medidaCorporal = { findMany: jest.fn().mockResolvedValue(noBanco), upsert: jest.fn() };
  const log = { warn: jest.fn() };
  return { ctx: { tx: { medidaCorporal }, userId: 'u1', now: agora, log } as any, medidaCorporal, log };
}

describe('applyMedidasCorporais', () => {
  it('sem linhas, não consulta o banco', async () => {
    const { ctx, medidaCorporal } = contexto();
    await applyMedidasCorporais(ctx, []);
    expect(medidaCorporal.findMany).not.toHaveBeenCalled();
  });

  it('cria a medição da conta com os valores enviados', async () => {
    const { ctx, medidaCorporal } = contexto();
    await applyMedidasCorporais(ctx, [linha()]);
    expect(medidaCorporal.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'm1' },
      create: expect.objectContaining({
        id: 'm1', userId: 'u1', valores: { 'circ.cintura': 82.5, 'dobra.triceps': 12 },
        dataRegistro: T1, dirty: false, serverUpdatedAt: agora,
      }),
    }));
  });

  it('a versão mais nova vence; a mais antiga não sobrescreve', async () => {
    const guardada = { ...linha({ updatedAt: T2, valores: { 'circ.cintura': 80 } }), userId: 'u1' };
    const { ctx, medidaCorporal } = contexto([guardada]);
    await applyMedidasCorporais(ctx, [linha({ updatedAt: T1 })]);
    expect(medidaCorporal.upsert.mock.calls[0][0].update.updatedAt).toBe(T2);

    const outro = contexto([{ ...guardada, updatedAt: T1 }]);
    await applyMedidasCorporais(outro.ctx, [linha({ updatedAt: T2, valores: { 'circ.cintura': 79 } })]);
    expect(outro.medidaCorporal.upsert.mock.calls[0][0].update).toMatchObject({ updatedAt: T2, valores: { 'circ.cintura': 79 } });
  });

  it('quando a versão guardada vence, o upsert leva a linha inteira (o Prisma valida o create mesmo ao atualizar)', async () => {
    const guardada = { ...linha({ updatedAt: T2, valores: { 'circ.cintura': 80 }, observacao: 'do outro aparelho' }), userId: 'u1' };
    const { ctx, medidaCorporal } = contexto([guardada]);
    await applyMedidasCorporais(ctx, [linha({ updatedAt: T1 })]);
    const { create, update } = medidaCorporal.upsert.mock.calls[0][0];
    expect(create).toMatchObject({ id: 'm1', dataRegistro: T1, valores: { 'circ.cintura': 80 }, observacao: 'do outro aparelho', createdAt: T1, userId: 'u1' });
    expect(update).toMatchObject({ dataRegistro: T1, valores: { 'circ.cintura': 80 }, observacao: 'do outro aparelho' });
    expect(Object.values(create)).not.toContain(undefined);
  });

  it('busca a linha inteira das que já existem', async () => {
    const { ctx, medidaCorporal } = contexto();
    await applyMedidasCorporais(ctx, [linha()]);
    expect(medidaCorporal.findMany).toHaveBeenCalledWith({ where: { id: { in: ['m1'] } } });
  });

  it('exclusão sobe como deletedAt', async () => {
    const { ctx, medidaCorporal } = contexto([{ ...linha(), userId: 'u1' }]);
    await applyMedidasCorporais(ctx, [linha({ deletedAt: T2 })]);
    expect(medidaCorporal.upsert.mock.calls[0][0].update.deletedAt).toBe(T2);
  });

  it('id que pertence a outra conta é pulado com aviso, sem gravar', async () => {
    const { ctx, medidaCorporal, log } = contexto([{ ...linha(), userId: 'outra' }]);
    await applyMedidasCorporais(ctx, [linha(), linha({ id: 'm2' })]);
    expect(medidaCorporal.upsert).toHaveBeenCalledTimes(1);
    expect(medidaCorporal.upsert.mock.calls[0][0].where).toEqual({ id: 'm2' });
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it('o pull devolve só os campos do contrato', () => {
    expect(mapMedidaCorporal({ ...linha(), userId: 'u1', dirty: false, serverUpdatedAt: agora })).toEqual(linha());
  });
});
