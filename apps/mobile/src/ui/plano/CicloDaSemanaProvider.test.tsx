import { createElement, useContext } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { type Plano, posicaoNoPlano } from '../../domain/plano/entities/Plano';
import { CicloDaSemanaContext } from '../shared/cicloDaSemana';
import { TabActivityContext } from '../shared/tabActivity';

import type { PlanoCicloDependencies } from './hooks/usePlanoCicloController';
import { CicloDaSemanaProvider } from './CicloDaSemanaProvider';

vi.mock('../shared/i18n', () => ({
  useT: () => (key: string, params?: Record<string, unknown>) => (params ? `${key}:${JSON.stringify(params)}` : key),
}));

const plano: Plano = {
  id: 'p', nome: 'Ciclo', dataInicio: '2026-12-07', blocoAplicadoId: 'acc',
  blocos: [{ id: 'acc', nome: 'Acumulação', ordem: 1, objetivo: 'hipertrofia', semanas: 4, regra: 'dupla' }],
};
const posicao = posicaoNoPlano(plano, new Date('2026-12-15T12:00:00'))!;

function deps(over: Partial<PlanoCicloDependencies> = {}): PlanoCicloDependencies {
  return {
    planoRepository: { getAtivo: vi.fn(async () => plano), getSemanaDoBloco: vi.fn() },
    aplicarBlocoDoDia: { execute: vi.fn(async () => ({ posicao, trocouDeBloco: false })) },
    salvarPlano: { execute: vi.fn() },
    setDiaDoBloco: { execute: vi.fn() },
    ...over,
  } as PlanoCicloDependencies;
}

const vistos: (string | null)[] = [];
function Leitor() {
  vistos.push(useContext(CicloDaSemanaContext)?.bloco ?? null);
  return null;
}
const arvore = (d: PlanoCicloDependencies, ativa: boolean) =>
  createElement(TabActivityContext.Provider, { value: ativa },
    createElement(CicloDaSemanaProvider, { deps: d, children: createElement(Leitor) }));

describe('CicloDaSemanaProvider', () => {
  it('fornece o ciclo de hoje às telas da aba', async () => {
    vistos.length = 0;
    await act(async () => { TestRenderer.create(arvore(deps(), true)); });
    expect(vistos.at(-1)).toBe('Acumulação');
  });

  it('confere o bloco do dia de novo ao voltar para a aba', async () => {
    const d = deps();
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(arvore(d, true)); });
    await act(async () => { renderer.update(arvore(d, false)); });
    expect(d.aplicarBlocoDoDia.execute).toHaveBeenCalledTimes(1);
    await act(async () => { renderer.update(arvore(d, true)); });
    expect(d.aplicarBlocoDoDia.execute).toHaveBeenCalledTimes(2);
  });

  it('falha ao ler o plano não derruba a aba: fica sem ciclo', async () => {
    vistos.length = 0;
    const d = deps({ aplicarBlocoDoDia: { execute: vi.fn(async () => { throw new Error('banco'); }) } });
    await act(async () => { TestRenderer.create(arvore(d, true)); });
    expect(vistos.at(-1)).toBeNull();
  });
});
