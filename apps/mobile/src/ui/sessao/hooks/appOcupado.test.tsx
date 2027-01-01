import { createElement } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { EsperaDaTransacaoEsgotadaError } from '../../../domain/shared/errors/EsperaDaTransacaoEsgotadaError';
import { enUS } from '../../shared/i18n/translations/en-US';
import { ptBR } from '../../shared/i18n/translations/pt-BR';
import { type TreinoListControllerDependencies, useTreinoListController } from '../../treinos/hooks/useTreinoListController';

import { type SessaoDecisaoControllerDependencies, useSessaoDecisaoController } from './useSessaoDecisaoController';
import { type SessaoFeatureControllerDependencies, useSessaoFeatureController } from './useSessaoFeatureController';

/** #310 item 6: sem a vez no banco, quem inicia, salva ou duplica também ouve que nada foi gravado. */

const idioma = vi.hoisted(() => ({ atual: 'pt-BR' as 'pt-BR' | 'en-US' }));
vi.mock('../../shared/i18n', async () => {
  const { translate } = await import('../../shared/i18n/core');
  return { translate, useLocale: () => idioma.atual };
});

const ocupado = { execute: async () => { throw new EsperaDaTransacaoEsgotadaError(); } };
const vazio = { execute: async () => [] };
const logger = { error: () => {} };

const montar = async <T,>(hook: () => T): Promise<() => T> => {
  let estado!: T;
  const Sonda = () => { estado = hook(); return null; };
  await act(async () => { TestRenderer.create(createElement(Sonda)); });
  return () => estado;
};

const sessao = () => {
  const dependencies = {
    getSessaoAtiva: { execute: async () => null }, iniciarSessao: ocupado, iniciarSessaoLivre: ocupado,
    sugerirTreino: { execute: async () => null }, listTreinos: vazio, listTreinoExercicios: vazio,
    onTreinosSincronizados: () => () => {}, logger,
  } as unknown as SessaoFeatureControllerDependencies;
  return montar(() => useSessaoFeatureController(dependencies));
};

beforeEach(() => { idioma.atual = 'pt-BR'; });

describe.each([['pt-BR', ptBR], ['en-US', enUS]] as const)('app ocupado (%s)', (locale, textos) => {
  beforeEach(() => { idioma.atual = locale; });
  const mensagem = textos.sessao.errors.esperaEsgotada;

  it.each(['onIniciarSessao', 'onIniciarLivre'] as const)('%s', async (acao) => {
    const estado = await sessao();
    await act(async () => { await estado()[acao]('t1'); });
    expect(estado().errorMessage).toBe(mensagem);
  });

  it('salvar como treino', async () => {
    const dependencies = { salvarSessaoComoTreino: ocupado, logger } as unknown as SessaoDecisaoControllerDependencies;
    const estado = await montar(() => useSessaoDecisaoController('s1', { tipo: 'salvar_como_treino', nomeAtual: 'A', totalExercicios: 1 }, dependencies, () => {}));
    await act(async () => { await estado().onSalvarComoTreino(); });
    expect(estado().errorMessage).toBe(mensagem);
  });

  it('duplicar treino', async () => {
    const dependencies = {
      listTreinos: vazio, countExerciciosByTreino: async () => ({}), duplicarTreino: ocupado,
      onTreinosSincronizados: () => () => {}, logger,
    } as unknown as TreinoListControllerDependencies;
    const estado = await montar(() => useTreinoListController(dependencies, () => {}));
    await act(async () => { await estado().onDuplicate('a'); });
    expect(estado().errorMessage).toBe(mensagem);
  });
});
