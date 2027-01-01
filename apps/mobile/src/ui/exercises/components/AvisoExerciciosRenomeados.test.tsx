import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ExercicioRenomeado } from '../../../domain/exercises/repositories/AvisosExercicioRenomeado';
import { translate } from '../../shared/i18n/core';

import { AvisoExerciciosRenomeados } from './AvisoExerciciosRenomeados';

const host = vi.hoisted(() => (name: string) => (props: Record<string, unknown>) =>
  createElement(name, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  Pressable: host('Pressable'), ScrollView: host('ScrollView'), Text: host('Text'), View: host('View'), StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, p) => String(p) }) }));
vi.mock('../../shared/i18n', async () => {
  const core = await import('../../shared/i18n/core');
  return { useT: () => (chave: Parameters<typeof core.translate>[1], v?: Parameters<typeof core.translate>[2]) => core.translate('pt-BR', chave, v) };
});

const A = { exercicioId: 'a', nomeAntigo: 'Flexao', nomeNovo: 'Flexao (2)' };
const B = { exercicioId: 'b', nomeAntigo: 'Remada', nomeNovo: 'Remada (3)' };
const logger = { info: vi.fn(), error: vi.fn() };

let guardados: ExercicioRenomeado[];
let ouvinte: (() => void) | undefined;
const avisos = {
  pendentes: vi.fn(async () => [...guardados]),
  dispensar: vi.fn(async (vistos: readonly ExercicioRenomeado[]) => { guardados = guardados.filter((g) => !vistos.includes(g)); }),
  acompanhar: vi.fn((aoMudar: () => void) => { ouvinte = aoMudar; return () => { ouvinte = undefined; }; }),
};

const abrir = async (modulo = 'sessao', r?: ReactTestRenderer): Promise<ReactTestRenderer> => {
  let tela = r;
  await act(async () => {
    const elemento = createElement(AvisoExerciciosRenomeados, { avisos, logger, modulo });
    if (tela) tela.update(elemento);
    else tela = TestRenderer.create(elemento);
  });
  return tela as ReactTestRenderer;
};
const textos = (r: ReactTestRenderer) => r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => n.props.children as string);
const tocarEntendi = (r: ReactTestRenderer) => act(async () => {
  (r.root.find((n) => (n.type as unknown) === 'Pressable').props.onPress as () => void)();
});

beforeEach(() => {
  vi.clearAllMocks();
  guardados = [A, B];
  ouvinte = undefined;
});

describe('AvisoExerciciosRenomeados', () => {
  it('diz o nome antigo e o novo de cada exercício, e some ao dispensar sem voltar na próxima abertura', async () => {
    const r = await abrir();
    expect(textos(r)).toEqual([
      'Seu exercício "Flexão" passou a se chamar "Flexão (2)" porque o catálogo ganhou um exercício com esse nome.',
      'Seu exercício "Remada" passou a se chamar "Remada (3)" porque o catálogo ganhou um exercício com esse nome.',
      'Entendi',
    ]);

    await tocarEntendi(r);

    expect(avisos.dispensar).toHaveBeenCalledWith([A, B]);
    expect(r.toJSON()).toBeNull();
    expect((await abrir()).toJSON()).toBeNull();
  });

  it('aparece quando a carga termina com o app aberto, e ao trocar de aba depois de um sync', async () => {
    guardados = [];
    const r = await abrir();
    expect(r.toJSON()).toBeNull();

    guardados = [A];
    await act(async () => { ouvinte?.(); });
    expect(textos(r)).toHaveLength(2);

    guardados = [A, B];
    await abrir('treinos', r);
    expect(textos(r)).toHaveLength(3);
  });

  it('falha ao ler ou ao dispensar só vai para o registro de erros', async () => {
    avisos.dispensar.mockRejectedValueOnce(new Error('banco'));
    const r = await abrir();
    await tocarEntendi(r);
    avisos.pendentes.mockRejectedValueOnce(new Error('banco'));
    await abrir('treinos', r);

    expect(r.toJSON()).toBeNull();
    expect(logger.error).toHaveBeenCalledTimes(2);
  });

  it('em inglês', () => {
    expect(translate('en-US', 'exercises.renomeado.aviso', { antigo: 'X', novo: 'X (2)' }))
      .toBe('Your exercise "X" is now called "X (2)" because the catalog added an exercise with that name.');
  });
});
