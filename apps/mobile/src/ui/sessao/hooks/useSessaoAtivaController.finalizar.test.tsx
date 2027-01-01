import { createElement } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SessaoEncerradaError } from '../../../application/sessoes/errors/SessaoEncerradaError';
import type { SessaoTreinoPrimitives } from '../../../domain/sessoes/entities/SessaoTreino';

import { type SessaoAtivaControllerDependencies, useSessaoAtivaController } from './useSessaoAtivaController';

/** #310 item 5: com a finalização já confirmada no banco, a pessoa não pode ficar presa na sessão. */

vi.mock('../../shared/i18n', () => ({ useLocale: () => 'pt-BR', translate: (_l: string, chave: string) => chave }));

const sessao = { id: 's1', status: 'em_andamento', dataHoraFim: null } as SessaoTreinoPrimitives;
const finalizada = { ...sessao, status: 'finalizada', dataHoraFim: '2027-01-01T11:00:00.000Z' } as SessaoTreinoPrimitives;

let banco: SessaoTreinoPrimitives;
let falharReleitura: boolean;
let controle: ReturnType<typeof useSessaoAtivaController>;
const finalizar = vi.fn(async () => {
  if (banco.status !== 'em_andamento') throw new SessaoEncerradaError();
  banco = finalizada;
  return finalizada;
});
const onFinalizado = vi.fn();
const onCancelado = vi.fn();

const montar = async () => {
  const dependencies = {
    getSessaoDetalhe: {
      execute: async () => {
        if (falharReleitura) throw new Error('leitura');
        return { sessao: banco, exercicios: [] };
      },
    },
    sugerirProgressao: { executeLote: async () => new Map() },
    finalizarSessao: { execute: finalizar },
    getDecisaoFinalizacao: { execute: async () => ({ tipo: 'nenhuma' }) },
    logger: { error: () => {} },
  } as unknown as SessaoAtivaControllerDependencies;
  const Sonda = () => { controle = useSessaoAtivaController(sessao, dependencies, onFinalizado, onCancelado); return null; };
  await act(async () => { TestRenderer.create(createElement(Sonda)); });
};

beforeEach(() => {
  banco = sessao;
  falharReleitura = false;
  finalizar.mockClear();
  onFinalizado.mockClear();
  onCancelado.mockClear();
});

describe('finalizar a sessão', () => {
  it('confirmou e a releitura falhou: segue para a sessão finalizada, sem erro', async () => {
    await montar();
    falharReleitura = true;
    await act(async () => { await controle.onFinalizar(); });

    expect(onFinalizado).toHaveBeenCalledWith({ sessao: finalizada, exercicios: [] }, { tipo: 'nenhuma' });
    expect(controle.errorMessage).toBeNull();
  });

  it('a sessão já estava finalizada: segue o fluxo, sem erro', async () => {
    await montar();
    banco = finalizada;
    await act(async () => { await controle.onFinalizar(); });

    expect(onFinalizado).toHaveBeenCalledWith({ sessao: finalizada, exercicios: [] }, { tipo: 'nenhuma' });
    expect(controle.errorMessage).toBeNull();
  });

  it('já encerrada e sem conseguir reler: não afirma que finalizou, mostra o erro e libera o botão', async () => {
    await montar();
    banco = finalizada;
    falharReleitura = true;
    await act(async () => { await controle.onFinalizar(); });

    expect(onFinalizado).not.toHaveBeenCalled();
    expect(controle.errorMessage).toBe('sessao.errors.finalizar');
    expect(controle.isFinalizing).toBe(false);
  });

  it('a sessão foi cancelada em outro aparelho: sai como cancelada, nunca como finalizada', async () => {
    await montar();
    banco = { ...sessao, status: 'cancelada' } as SessaoTreinoPrimitives;
    await act(async () => { await controle.onFinalizar(); });

    expect(onFinalizado).not.toHaveBeenCalled();
    expect(onCancelado).toHaveBeenCalledTimes(1);
    expect(controle.errorMessage).toBeNull();
  });

  it('a finalização falhou de fato: mostra o erro e libera o botão', async () => {
    await montar();
    finalizar.mockRejectedValueOnce(new Error('disco cheio'));
    await act(async () => { await controle.onFinalizar(); });

    expect(onFinalizado).not.toHaveBeenCalled();
    expect(controle.errorMessage).toBe('sessao.errors.finalizar');
    expect(controle.isFinalizing).toBe(false);
  });
});
