import { applySessaoExercicios, mapSessaoExercicio } from './sessao-exercicios.applier';
import { applyTreinoExercicios, mapTreinoExercicio } from './treino-exercicios.applier';
import type { ApplyCtx } from './types';

const T1 = '2026-12-30T10:00:00.000Z';

function contexto() {
  const tx = {
    treino: { findMany: jest.fn(async () => [{ id: 't1' }]) },
    sessaoTreino: { findMany: jest.fn(async () => [{ id: 's1' }]) },
    treinoExercicio: { findMany: jest.fn(async () => []), upsert: jest.fn() },
    sessaoExercicio: { findMany: jest.fn(async () => []), upsert: jest.fn() },
  };
  const ctx = { tx, userId: 'u1', now: new Date(T1), log: { warn: jest.fn() } } as unknown as ApplyCtx;
  return { tx, ctx };
}

const daFicha = (over = {}) => ({
  id: 'te1', treinoId: 't1', exercicioId: 'ex1', ordem: 1, seriesRecomendadas: 3, execucoesRecomendadas: 8,
  cargaPadrao: null, tempoDescansoSegundos: null, metodo: 'tradicional', grupoId: null,
  duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null, intensidadeRecomendada: null,
  updatedAt: T1, deletedAt: null, ...over,
});

describe('faixa de repetições e esforço alvo no sync', () => {
  it('grava teto e esforço do exercício da ficha, na criação e na atualização', async () => {
    const { tx, ctx } = contexto();
    await applyTreinoExercicios(ctx, [daFicha({ execucoesMaximas: 12, rirAlvo: 2 })] as never);
    const { create, update } = tx.treinoExercicio.upsert.mock.calls[0][0];
    expect(create).toMatchObject({ execucoesRecomendadas: 8, execucoesMaximas: 12, rirAlvo: 2 });
    expect(update).toMatchObject({ execucoesMaximas: 12, rirAlvo: 2 });
  });

  it('cliente antigo não apaga a faixa: campo ausente não entra na atualização', async () => {
    const { tx, ctx } = contexto();
    await applyTreinoExercicios(ctx, [daFicha()] as never);
    const { update } = tx.treinoExercicio.upsert.mock.calls[0][0];
    expect(update.execucoesMaximas).toBeUndefined();
    expect(update.rirAlvo).toBeUndefined();
  });

  it('nulo explícito limpa a faixa', async () => {
    const { tx, ctx } = contexto();
    await applyTreinoExercicios(ctx, [daFicha({ execucoesMaximas: null, rirAlvo: null })] as never);
    expect(tx.treinoExercicio.upsert.mock.calls[0][0].update).toMatchObject({ execucoesMaximas: null, rirAlvo: null });
  });

  it('grava teto e esforço no exercício da sessão', async () => {
    const { tx, ctx } = contexto();
    await applySessaoExercicios(ctx, [{
      id: 'se1', sessaoTreinoId: 's1', exercicioId: 'ex1', ordem: 1, nomeSnapshot: 'Supino', grupoMuscularSnapshot: 'peito',
      categoriaSnapshot: 'forca', realizado: false, seriesRecomendadas: 3, execucoesRecomendadas: 8,
      execucoesMaximas: 12, rirAlvo: 1, updatedAt: T1, deletedAt: null,
    }] as never);
    expect(tx.sessaoExercicio.upsert).toHaveBeenCalledTimes(1);
    const { create, update } = tx.sessaoExercicio.upsert.mock.calls[0][0];
    expect(create).toMatchObject({ execucoesMaximas: 12, rirAlvo: 1 });
    expect(update).toMatchObject({ execucoesMaximas: 12, rirAlvo: 1 });
  });

  it('devolve os campos no pull; linha antiga sai com nulo', () => {
    expect(mapTreinoExercicio({ id: 'te1', execucoesMaximas: 12, rirAlvo: 2 })).toMatchObject({ execucoesMaximas: 12, rirAlvo: 2 });
    expect(mapTreinoExercicio({ id: 'te1' })).toMatchObject({ execucoesMaximas: null, rirAlvo: null });
    expect(mapSessaoExercicio({ id: 'se1', execucoesMaximas: 10, rirAlvo: 0 })).toMatchObject({ execucoesMaximas: 10, rirAlvo: 0 });
  });
});
