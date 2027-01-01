import type { MedidaCorporalSyncRow, PlanoSyncRow, SyncRequest, SyncResponse } from '@academia/contracts';
import { describe, expect, it, vi } from 'vitest';

import { SyncEngine } from './SyncEngine';

const T = '2026-12-30T10:00:00.000Z';
const medida: MedidaCorporalSyncRow = { id: 'm1', dataRegistro: T, valores: { 'circ.cintura': 82 }, observacao: null, createdAt: T, updatedAt: T, deletedAt: null };
const plano: PlanoSyncRow = { id: 'plano-padrao', nome: 'Ciclo', dataInicio: null, ativo: true, createdAt: T, updatedAt: T, deletedAt: null };
const vazio = (): SyncResponse['serverChanges'] => ({
  exercises: [], treinos: [], treinoExercicios: [], sessaoTreinos: [], sessaoExercicios: [],
  seriesRegistradas: [], serieSegmentos: [], registrosPeso: [], userSettings: [], exerciseAlternatives: [],
});
const recusa = () => Object.assign(new Error('Bad Request'), { status: 400 });

function montar(resposta: SyncResponse['serverChanges'], opcoes: { pendentes?: MedidaCorporalSyncRow[]; comMedidas?: boolean; planos?: PlanoSyncRow[] } = {}) {
  const repo = () => ({ getDirty: vi.fn(async () => []), applyServerRows: vi.fn(async () => undefined) });
  const medidaRepo = { getDirty: vi.fn(async () => opcoes.pendentes ?? [medida]), applyServerRows: vi.fn(async () => undefined) };
  const planoRepo = { getDirty: vi.fn(async () => ({ planos: opcoes.planos ?? [], planoBlocos: [] })), applyServerRows: vi.fn(async () => undefined) };
  const sync = vi.fn(async (_pedido: SyncRequest) => ({ serverChanges: resposta, newCursor: 'c1' }));
  const storage = { getItem: vi.fn(async () => null), setItem: vi.fn(async () => undefined) };
  const engine = new SyncEngine(
    { sync }, storage, repo(), repo(), repo(), repo(), repo(), repo(), repo(), repo(), repo(),
    undefined, { attempts: 1, baseDelayMs: 0 }, undefined, planoRepo, opcoes.comMedidas === false ? undefined : medidaRepo,
  );
  return { engine, sync, medidaRepo, storage };
}

describe('SyncEngine — medidas corporais', () => {
  it('envia as medições pendentes no pedido', async () => {
    const { engine, sync } = montar(vazio());
    await engine.run();
    expect(sync.mock.calls[0][0].changes.medidasCorporais).toEqual([medida]);
  });

  it('sem medição pendente, o pedido sai sem o campo', async () => {
    const { engine, sync } = montar(vazio(), { pendentes: [] });
    await engine.run();
    expect(sync.mock.calls[0][0].changes).not.toHaveProperty('medidasCorporais');
  });

  it('aplica as medições que chegam do servidor', async () => {
    const { engine, medidaRepo } = montar({ ...vazio(), medidasCorporais: [medida] }, { pendentes: [] });
    await engine.run();
    expect(medidaRepo.applyServerRows).toHaveBeenCalledWith([medida]);
  });

  it('servidor anterior às medidas (sem o campo na resposta) não aplica nada nem falha', async () => {
    const { engine, medidaRepo } = montar(vazio(), { pendentes: [] });
    await engine.run();
    expect(medidaRepo.applyServerRows).not.toHaveBeenCalled();
  });

  it('servidor que recusa o campo (400): o backup segue sem as medidas', async () => {
    const { engine, sync, storage } = montar(vazio());
    sync.mockRejectedValueOnce(recusa());
    await engine.run();
    expect(sync).toHaveBeenCalledTimes(2);
    expect(sync.mock.calls[1][0].changes).not.toHaveProperty('medidasCorporais');
    expect(storage.setItem).toHaveBeenCalled();
  });

  it('recusado com medidas e plano: tenta sem as medidas e depois só sem o plano', async () => {
    const { engine, sync } = montar(vazio(), { planos: [plano] });
    sync.mockRejectedValueOnce(recusa()).mockRejectedValueOnce(recusa());
    await engine.run();
    expect(sync).toHaveBeenCalledTimes(3);
    expect(sync.mock.calls[1][0].changes).toHaveProperty('planos');
    expect(sync.mock.calls[1][0].changes).not.toHaveProperty('medidasCorporais');
    expect(sync.mock.calls[2][0].changes).not.toHaveProperty('planos');
    // O plano é que era recusado: as medidas sobem sem ele.
    expect(sync.mock.calls[2][0].changes.medidasCorporais).toEqual([medida]);
  });

  it('recusado de todo jeito com os campos novos: o backup segue sem os dois', async () => {
    const { engine, sync } = montar(vazio(), { planos: [plano] });
    sync.mockRejectedValueOnce(recusa()).mockRejectedValueOnce(recusa()).mockRejectedValueOnce(recusa());
    await engine.run();
    expect(sync).toHaveBeenCalledTimes(4);
    expect(sync.mock.calls[3][0].changes).not.toHaveProperty('planos');
    expect(sync.mock.calls[3][0].changes).not.toHaveProperty('medidasCorporais');
  });

  it('recusa que persiste sem os campos novos é erro de verdade', async () => {
    const { engine, sync } = montar(vazio());
    sync.mockRejectedValue(recusa());
    await expect(engine.run()).rejects.toThrow('Bad Request');
    expect(sync).toHaveBeenCalledTimes(2);
  });

  it('aparelho sem o repositório de medidas não envia nem aplica', async () => {
    const { engine, sync, medidaRepo } = montar({ ...vazio(), medidasCorporais: [medida] }, { comMedidas: false });
    await engine.run();
    expect(sync.mock.calls[0][0].changes).not.toHaveProperty('medidasCorporais');
    expect(medidaRepo.applyServerRows).not.toHaveBeenCalled();
  });
});
