import { describe, expect, it, vi } from 'vitest';

import type { Plano, PosicaoNoPlano } from '../../../domain/plano/entities/Plano';
import { act, renderHook } from '../../../test/renderHook';
import { adicionarBloco, criarRascunho, definirDia, semanaVazia } from '../presenters/rascunhoPlano';

import { type PlanoCicloDependencies, usePlanoCicloController } from './usePlanoCicloController';

const plano: Plano = {
  id: 'p', nome: 'Meu plano', dataInicio: null, blocoAplicadoId: 'b1',
  blocos: [{ id: 'b1', nome: 'Bloco 1', ordem: 1, objetivo: 'livre', semanas: null, regra: 'livre' }],
};
const posicao: PosicaoNoPlano = {
  bloco: plano.blocos[0], indiceBloco: 0, semanaNoBloco: 1, semanaNoPlano: 1, totalSemanas: null, naoIniciado: false, encerrado: false,
};

function deps(over: Partial<PlanoCicloDependencies> = {}) {
  return {
    planoRepository: { getAtivo: vi.fn(async () => plano), getSemanaDoBloco: vi.fn(async () => ({ ...semanaVazia(), seg: 'tr-a' })) },
    aplicarBlocoDoDia: { execute: vi.fn(async () => ({ posicao, trocouDeBloco: false })) },
    salvarPlano: { execute: vi.fn(async () => ({ plano, posicao })) },
    setDiaDoBloco: { execute: vi.fn(async () => undefined) },
    ...over,
  } satisfies PlanoCicloDependencies;
}

async function flush() {
  for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve(); });
}

describe('usePlanoCicloController', () => {
  it('carrega o plano e a posição de hoje sem avisar troca de semana', async () => {
    const d = deps();
    const onSemanaMudou = vi.fn();
    const { result } = await renderHook(() => usePlanoCicloController(d, onSemanaMudou));
    await flush();

    expect(result.current.plano).toEqual(plano);
    expect(result.current.posicao).toEqual(posicao);
    expect(onSemanaMudou).not.toHaveBeenCalled();
  });

  it('avisa quando o calendário virou o bloco', async () => {
    const d = deps({ aplicarBlocoDoDia: { execute: vi.fn(async () => ({ posicao, trocouDeBloco: true })) } });
    const onSemanaMudou = vi.fn();
    await renderHook(() => usePlanoCicloController(d, onSemanaMudou));
    await flush();
    expect(onSemanaMudou).toHaveBeenCalledTimes(1);
  });

  it('falha ao ler o ciclo não derruba a aba: fica sem plano', async () => {
    const d = deps({ aplicarBlocoDoDia: { execute: vi.fn(async () => { throw new Error('db'); }) } });
    const { result } = await renderHook(() => usePlanoCicloController(d, vi.fn()));
    await flush();
    expect(result.current.plano).toBeNull();
    expect(result.current.posicao).toBeNull();
  });

  it('abre a edição com a semana modelo de cada bloco', async () => {
    const d = deps();
    const { result } = await renderHook(() => usePlanoCicloController(d, vi.fn()));
    await flush();
    await expect(result.current.carregarParaEdicao()).resolves.toEqual({ plano, semanas: { b1: { ...semanaVazia(), seg: 'tr-a' } } });
  });

  it('sem plano não há o que editar', async () => {
    const d = deps();
    vi.mocked(d.planoRepository.getAtivo).mockResolvedValue(null as never);
    const { result } = await renderHook(() => usePlanoCicloController(d, vi.fn()));
    await flush();
    await expect(result.current.carregarParaEdicao()).resolves.toBeNull();
  });

  it('salvar grava a estrutura, depois os dias alterados nos ids definitivos, e avisa', async () => {
    const salvo: Plano = {
      ...plano,
      blocos: [{ ...plano.blocos[0], semanas: 4 }, { id: 'gerado', nome: 'Bloco 2', ordem: 2, objetivo: 'hipertrofia', semanas: 4, regra: 'dupla' }],
    };
    const d = deps({ salvarPlano: { execute: vi.fn(async () => ({ plano: salvo, posicao })) } });
    const onSemanaMudou = vi.fn();
    const { result } = await renderHook(() => usePlanoCicloController(d, onSemanaMudou));
    await flush();

    let rascunho = adicionarBloco(criarRascunho(plano, { b1: semanaVazia() }), 'Bloco 2');
    rascunho = definirDia(rascunho, 'b1', 'seg', 'tr-a');
    rascunho = definirDia(rascunho, 'novo-1', 'qua', 'tr-b');
    await act(async () => { await result.current.salvar(rascunho); });

    expect(d.salvarPlano.execute).toHaveBeenCalledWith({
      nome: 'Meu plano', dataInicio: null,
      blocos: [
        { id: 'b1', nome: 'Bloco 1', objetivo: 'livre', semanas: 4, regra: 'livre' },
        { id: null, nome: 'Bloco 2', objetivo: 'hipertrofia', semanas: 4, regra: 'dupla' },
      ],
    });
    expect(vi.mocked(d.setDiaDoBloco.execute).mock.calls).toEqual([['b1', 'seg', 'tr-a'], ['gerado', 'qua', 'tr-b']]);
    expect(onSemanaMudou).toHaveBeenCalledTimes(1);
  });
});
