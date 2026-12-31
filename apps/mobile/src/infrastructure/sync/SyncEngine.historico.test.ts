import type { PlanoSyncRow, SyncRequest, SyncResponse } from '@academia/contracts';
import { expect, it, vi } from 'vitest';

import { SyncEngine } from './SyncEngine';

const T = '2026-12-29T10:00:00.000Z';
const plano: PlanoSyncRow = {
  id: 'prescrito:aluno:p', nome: 'Ciclo', dataInicio: '2027-02-01', ativo: true, createdAt: T, updatedAt: T, deletedAt: null,
  historicoDoInicio: [{ de: '2027-01-04', ate: '2027-02-06', inicio: '2027-01-04', blocos: [] }],
};
const peso = { id: 'peso-1' };
const vazio: SyncResponse['serverChanges'] = {
  exercises: [], treinos: [], treinoExercicios: [], sessaoTreinos: [], sessaoExercicios: [],
  seriesRegistradas: [], serieSegmentos: [], registrosPeso: [], userSettings: [], exerciseAlternatives: [],
};

it('API anterior ao campo: o resto do backup sobe e o plano com histórico continua pendente', async () => {
  const repo = (pendentes: unknown[] = []) => ({ getDirty: vi.fn(async () => pendentes as never[]), applyServerRows: vi.fn(async () => undefined) });
  const planoRepo = { getDirty: vi.fn(async () => ({ planos: [plano], planoBlocos: [] })), applyServerRows: vi.fn(async () => undefined) };
  // Como a API antiga responde a um campo que não conhece.
  const sync = vi.fn(async (pedido: SyncRequest) => {
    if (pedido.changes.planos) throw Object.assign(new Error('Sync failed: 400'), { status: 400 });
    return { serverChanges: vazio, newCursor: 'c1' };
  });
  const storage = { getItem: vi.fn(async () => null), setItem: vi.fn(async () => undefined) };
  const engine = new SyncEngine(
    { sync }, storage, repo(), repo(), repo(), repo(), repo(), repo(), repo(), repo([peso]), repo(),
    undefined, { attempts: 1, baseDelayMs: 0 }, undefined, planoRepo,
  );

  await engine.run();

  expect(sync).toHaveBeenCalledTimes(2);
  expect(sync.mock.calls[1][0].changes).toMatchObject({ registrosPeso: [peso] });
  expect(sync.mock.calls[1][0].changes).not.toHaveProperty('planos');
  // Nada veio do servidor para o plano: a linha local segue marcada para subir.
  expect(planoRepo.applyServerRows).not.toHaveBeenCalled();
});
