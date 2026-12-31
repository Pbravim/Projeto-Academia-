import { describe, expect, it, vi } from 'vitest';

import type { SessaoTreinoPrimitives } from '../../../domain/sessoes/entities/SessaoTreino';
import { act, renderHook } from '../../../test/renderHook';

import { type SessaoFeatureControllerDependencies, useSessaoFeatureController } from './useSessaoFeatureController';

vi.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'pt-BR' }] }));
vi.mock('expo-sqlite', () => ({}));

const emAndamento: SessaoTreinoPrimitives = {
  id: 's1', treinoId: 't1', treinoNomeSnapshot: 'Treino A', dataHoraInicio: '2026-05-21T10:00:00.000Z', dataHoraFim: null, status: 'em_andamento',
};

function montar(getSessaoAtiva: ReturnType<typeof vi.fn>) {
  let avisar = () => {};
  const cancelar = vi.fn();
  const deps = {
    getSessaoAtiva: { execute: getSessaoAtiva },
    iniciarSessao: { execute: vi.fn() }, iniciarSessaoLivre: { execute: vi.fn() },
    sugerirTreino: { execute: vi.fn().mockResolvedValue(null) },
    listTreinos: { execute: vi.fn().mockResolvedValue([]) },
    listTreinoExercicios: { execute: vi.fn().mockResolvedValue([]) },
    onTreinosSincronizados: () => vi.fn(),
    aoMudarConta: (ouvinte: () => void) => { avisar = ouvinte; return cancelar; },
    logger: { info: vi.fn(), error: vi.fn() },
  } as unknown as SessaoFeatureControllerDependencies;
  return { deps, avisar: () => avisar(), cancelar };
}
async function flush() {
  for (let i = 0; i < 3; i += 1) await act(async () => { await Promise.resolve(); });
}

describe('useSessaoFeatureController — troca de conta', () => {
  it('quem sai da conta no meio do treino deixa de ver o treino em andamento', async () => {
    const getSessaoAtiva = vi.fn().mockResolvedValueOnce(emAndamento).mockResolvedValue(null);
    const { deps, avisar } = montar(getSessaoAtiva);
    const { result } = await renderHook(() => useSessaoFeatureController(deps));
    await flush();
    expect(result.current.view).toBe('ativa');

    await act(async () => { avisar(); });
    await flush();
    expect(result.current.view).toBe('inicio');
  });

  it('quem entra de novo reencontra o treino que tinha deixado em andamento; ao desmontar, para de ouvir', async () => {
    const getSessaoAtiva = vi.fn().mockResolvedValueOnce(null).mockResolvedValue(emAndamento);
    const { deps, avisar, cancelar } = montar(getSessaoAtiva);
    const { result, unmount } = await renderHook(() => useSessaoFeatureController(deps));
    await flush();
    expect(result.current.view).toBe('inicio');

    await act(async () => { avisar(); });
    await flush();
    expect(result.current.view).toBe('ativa');
    await act(async () => { unmount(); });
    expect(cancelar).toHaveBeenCalledTimes(1);
  });
});
