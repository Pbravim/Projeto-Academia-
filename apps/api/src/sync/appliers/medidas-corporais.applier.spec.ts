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
    const guardada = { id: 'm1', userId: 'u1', updatedAt: T2, deletedAt: null, valores: { 'circ.cintura': 80 } };
    const { ctx, medidaCorporal } = contexto([guardada]);
    await applyMedidasCorporais(ctx, [linha({ updatedAt: T1 })]);
    expect(medidaCorporal.upsert.mock.calls[0][0].update.updatedAt).toBe(T2);

    const outro = contexto([{ ...guardada, updatedAt: T1 }]);
    await applyMedidasCorporais(outro.ctx, [linha({ updatedAt: T2, valores: { 'circ.cintura': 79 } })]);
    expect(outro.medidaCorporal.upsert.mock.calls[0][0].update).toMatchObject({ updatedAt: T2, valores: { 'circ.cintura': 79 } });
  });

  it('exclusão sobe como deletedAt', async () => {
    const { ctx, medidaCorporal } = contexto([{ id: 'm1', userId: 'u1', updatedAt: T1, deletedAt: null }]);
    await applyMedidasCorporais(ctx, [linha({ deletedAt: T2 })]);
    expect(medidaCorporal.upsert.mock.calls[0][0].update.deletedAt).toBe(T2);
  });

  it('id que pertence a outra conta é pulado com aviso, sem gravar', async () => {
    const { ctx, medidaCorporal, log } = contexto([{ id: 'm1', userId: 'outra', updatedAt: T1, deletedAt: null }]);
    await applyMedidasCorporais(ctx, [linha(), linha({ id: 'm2' })]);
    expect(medidaCorporal.upsert).toHaveBeenCalledTimes(1);
    expect(medidaCorporal.upsert.mock.calls[0][0].where).toEqual({ id: 'm2' });
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it('o pull devolve só os campos do contrato', () => {
    expect(mapMedidaCorporal({ ...linha(), userId: 'u1', dirty: false, serverUpdatedAt: agora })).toEqual(linha());
  });
});
