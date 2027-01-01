import { describe, expect, it, vi } from 'vitest';

import type { SessaoDetalhe } from '../../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import { SugerirProgressaoUseCase } from '../../../application/sessoes/use-cases/SugerirProgressaoUseCase';
import type { SessaoTreinoPrimitives } from '../../../domain/sessoes/entities/SessaoTreino';
import { InMemoryHistoricoRepository } from '../../../infrastructure/historico/InMemoryHistoricoRepository';
import { act, renderHook } from '../../../test/renderHook';

import { type SessaoAtivaControllerDependencies, useSessaoAtivaController } from './useSessaoAtivaController';

vi.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'pt-BR' }] }));
vi.mock('expo-sqlite', () => ({}));

/** #286: o chip "+2,5 kg" é só de carga × repetições; as duas telas leem `sugestoes` daqui. */
const sessao = { id: 's1', status: 'em_andamento' } as SessaoTreinoPrimitives;

const exercicio = (id: string, trackingTypeSnapshot: string) => ({
  sessaoExercicio: {
    id, sessaoTreinoId: 's1', exercicioId: `ex-${id}`, trackingTypeSnapshot,
    execucoesRecomendadas: 15, cargaPadrao: 1,
  },
  series: [],
});

describe('sugestão de progressão por tipo de registro', () => {
  it('só o exercício reps_load recebe sugestão', async () => {
    const historico = new InMemoryHistoricoRepository();
    for (const id of ['carga', 'reps', 'hold']) {
      for (const dia of ['2026-12-02', '2026-12-01']) {
        historico.seed(`ex-${id}`, {
          sessaoTreinoId: `${id}-${dia}`, nomeSnapshot: id, dataExecucao: `${dia}T10:00:00.000Z`,
          series: [{ id: `${id}-${dia}`, tipoSerie: 'valida', cargaKg: 1, repeticoes: 15, observacao: null, ordem: 1 }],
        });
      }
    }
    const detalhe = {
      sessao,
      exercicios: [exercicio('carga', 'reps_load'), exercicio('reps', 'reps_only'), exercicio('hold', 'hold')],
    } as unknown as SessaoDetalhe;
    const deps = {
      getSessaoDetalhe: { execute: vi.fn().mockResolvedValue(detalhe) },
      sugerirProgressao: new SugerirProgressaoUseCase({ historicoRepository: historico }),
      logger: { info: vi.fn(), error: vi.fn() },
    } as unknown as SessaoAtivaControllerDependencies;

    const { result } = await renderHook(() => useSessaoAtivaController(sessao, deps, () => undefined, () => undefined));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    expect(result.current.sugestoes.carga?.cargaSugerida).toBe(3.5);
    expect(result.current.sugestoes.reps).toBeNull();
    expect(result.current.sugestoes.hold).toBeNull();
  });
});
