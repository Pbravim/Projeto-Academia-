import { applySessaoTreinos } from './sessao-treinos.applier';

const T1 = '2026-12-30T10:00:00.000Z';
const agora = new Date('2026-12-30T12:00:00.000Z');

const linha = (over = {}) => ({
  id: 's1', treinoId: 't1', treinoNomeSnapshot: 'Treino A', dataHoraInicio: T1, dataHoraFim: T1,
  status: 'finalizada', arquivado: false, createdAt: T1, updatedAt: T1, deletedAt: null, ...over,
});

function contexto(fichasDaConta: string[]) {
  const sessaoTreino = { findMany: jest.fn().mockResolvedValue([]), upsert: jest.fn() };
  const treino = { findMany: jest.fn().mockResolvedValue(fichasDaConta.map((id) => ({ id }))) };
  return { ctx: { tx: { sessaoTreino, treino }, userId: 'u1', now: agora, log: { warn: jest.fn() } } as any, sessaoTreino, treino };
}
const criada = (mock: jest.Mock, chamada = 0) => mock.mock.calls[chamada][0].create;

describe('applySessaoTreinos', () => {
  it('sem linhas, não consulta o banco', async () => {
    const { ctx, sessaoTreino, treino } = contexto([]);
    await applySessaoTreinos(ctx, []);
    expect(sessaoTreino.findMany).not.toHaveBeenCalled();
    expect(treino.findMany).not.toHaveBeenCalled();
  });

  it('sessão de uma ficha da conta guarda a ligação com a ficha', async () => {
    const { ctx, sessaoTreino, treino } = contexto(['t1']);
    await applySessaoTreinos(ctx, [linha()]);
    expect(treino.findMany).toHaveBeenCalledWith({ where: { id: { in: ['t1'] }, userId: 'u1' }, select: { id: true } });
    expect(criada(sessaoTreino.upsert)).toMatchObject({ id: 's1', treinoId: 't1', userId: 'u1' });
  });

  it('sessão cuja ficha nunca chegou ao servidor entra sem a ligação, com o nome no snapshot, em vez de derrubar o backup', async () => {
    const { ctx, sessaoTreino } = contexto(['t1']);
    await applySessaoTreinos(ctx, [linha(), linha({ id: 's2', treinoId: 'nunca-enviada', treinoNomeSnapshot: 'Treino solto' })]);
    expect(criada(sessaoTreino.upsert, 0)).toMatchObject({ id: 's1', treinoId: 't1' });
    expect(criada(sessaoTreino.upsert, 1)).toMatchObject({ id: 's2', treinoId: null, treinoNomeSnapshot: 'Treino solto' });
  });

  it('ficha de outra conta não vale como ficha conhecida', async () => {
    // A consulta já filtra pela conta: a ficha de outro usuário não volta.
    const { ctx, sessaoTreino } = contexto([]);
    await applySessaoTreinos(ctx, [linha()]);
    expect(criada(sessaoTreino.upsert)).toMatchObject({ treinoId: null });
  });

  it('sessão que já veio sem ficha continua sem ficha e não gera consulta de fichas', async () => {
    const { ctx, sessaoTreino, treino } = contexto([]);
    await applySessaoTreinos(ctx, [linha({ treinoId: null })]);
    expect(treino.findMany).not.toHaveBeenCalled();
    expect(criada(sessaoTreino.upsert)).toMatchObject({ treinoId: null });
  });
});
