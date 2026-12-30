import type { PlanoBlocoSyncRow, PlanoSyncRow, SyncRequest, SyncResponse } from '@academia/contracts';
import { describe, expect, it, vi } from 'vitest';

import { SyncEngine } from './SyncEngine';

const T = '2026-12-29T10:00:00.000Z';
const plano: PlanoSyncRow = { id: 'plano-padrao', nome: 'Ciclo', dataInicio: null, ativo: true, createdAt: T, updatedAt: T, deletedAt: null };
const bloco: PlanoBlocoSyncRow = {
  id: 'bloco-padrao', planoId: 'plano-padrao', ordem: 1, nome: 'Base', objetivo: 'livre', semanas: null, regra: 'livre',
  regraParams: null, semana: { seg: 'tr-a', ter: null, qua: null, qui: null, sex: null, sab: null, dom: null }, updatedAt: T, deletedAt: null,
};
const vazio = (): SyncResponse['serverChanges'] => ({
  exercises: [], treinos: [], treinoExercicios: [], sessaoTreinos: [], sessaoExercicios: [],
  seriesRegistradas: [], serieSegmentos: [], registrosPeso: [], userSettings: [], exerciseAlternatives: [],
});

function montar(resposta: SyncResponse['serverChanges'], comPlano = true, pendentes = { planos: [plano], planoBlocos: [bloco] }) {
  const ordem: string[] = [];
  const repo = (nome: string) => ({
    getDirty: vi.fn(async () => []),
    applyServerRows: vi.fn(async () => { ordem.push(nome); }),
  });
  const planoRepo = {
    getDirty: vi.fn(async () => pendentes),
    applyServerRows: vi.fn(async () => { ordem.push('plano'); }),
  };
  const sync = vi.fn(async (_pedido: SyncRequest) => ({ serverChanges: resposta, newCursor: 'c1' }));
  const storage = { getItem: vi.fn(async () => null), setItem: vi.fn(async () => undefined) };
  const engine = new SyncEngine(
    { sync }, storage, repo('exercises'), repo('treinos'), repo('treinoExercicios'), repo('sessaoTreinos'),
    repo('sessaoExercicios'), repo('series'), repo('segmentos'), repo('peso'), repo('alternativas'),
    undefined, { attempts: 1, baseDelayMs: 0 }, undefined, comPlano ? planoRepo : undefined,
  );
  return { engine, sync, planoRepo, ordem };
}

describe('SyncEngine — plano em blocos', () => {
  it('envia plano e blocos pendentes no mesmo pedido', async () => {
    const { engine, sync } = montar(vazio());
    await engine.run();
    expect(sync.mock.calls[0][0].changes).toMatchObject({ planos: [plano], planoBlocos: [bloco] });
  });

  it('aplica o que chega depois dos treinos, a que a semana aponta', async () => {
    const treino = { id: 'tr-a', name: 'A', objetivo: null, createdAt: T, updatedAt: T, deletedAt: null };
    const { engine, planoRepo, ordem } = montar({ ...vazio(), treinos: [treino], planos: [plano], planoBlocos: [bloco] });
    await engine.run();
    expect(planoRepo.applyServerRows).toHaveBeenCalledWith([plano], [bloco]);
    expect(ordem).toEqual(['treinos', 'plano']);
  });

  it('avisa quem acompanha os treinos quando o plano mudou', async () => {
    const { engine } = montar({ ...vazio(), planoBlocos: [bloco] });
    const ouvinte = vi.fn();
    engine.subscribeTreinos(ouvinte);
    await engine.run();
    expect(ouvinte).toHaveBeenCalledTimes(1);
  });

  it('servidor anterior ao plano em blocos (sem os campos) não aplica nada nem falha', async () => {
    const { engine, planoRepo } = montar(vazio());
    await engine.run();
    expect(planoRepo.applyServerRows).not.toHaveBeenCalled();
  });

  it('sem nada do plano por enviar, o pedido sai sem os campos do plano', async () => {
    const { engine, sync } = montar(vazio(), true, { planos: [], planoBlocos: [] });
    await engine.run();
    expect(sync.mock.calls[0][0].changes).not.toHaveProperty('planos');
  });

  it('servidor que recusa os campos do plano (400): o backup segue sem eles', async () => {
    const { engine, sync } = montar({ ...vazio(), treinos: [] });
    sync.mockRejectedValueOnce(Object.assign(new Error('Bad Request'), { status: 400 }));
    await engine.run();
    expect(sync).toHaveBeenCalledTimes(2);
    expect(sync.mock.calls[0][0].changes).toHaveProperty('planos');
    expect(sync.mock.calls[1][0].changes).not.toHaveProperty('planos');
    expect(sync.mock.calls[1][0].changes).not.toHaveProperty('planoBlocos');
  });

  it('recusa que não é do plano continua sendo erro', async () => {
    const { engine, sync } = montar(vazio(), true, { planos: [], planoBlocos: [] });
    sync.mockRejectedValueOnce(Object.assign(new Error('Bad Request'), { status: 400 }));
    await expect(engine.run()).rejects.toThrow('Bad Request');
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('sem repositório de plano o pedido sai como antes', async () => {
    const { engine, sync } = montar(vazio(), false);
    await engine.run();
    expect(sync.mock.calls[0][0].changes).not.toHaveProperty('planos');
    expect(sync.mock.calls[0][0].changes).not.toHaveProperty('planoBlocos');
  });
});
