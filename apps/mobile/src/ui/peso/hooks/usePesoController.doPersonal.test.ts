import { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { DeleteRegistroPesoUseCase } from '../../../application/peso/use-cases/DeleteRegistroPesoUseCase';
import { ListRegistrosPesoUseCase } from '../../../application/peso/use-cases/ListRegistrosPesoUseCase';
import { RegistrarPesoUseCase } from '../../../application/peso/use-cases/RegistrarPesoUseCase';
import { UpdateRegistroPesoUseCase } from '../../../application/peso/use-cases/UpdateRegistroPesoUseCase';
import { RegistroPeso } from '../../../domain/peso/entities/RegistroPeso';
import { InMemoryRegistroPesoRepository } from '../../../infrastructure/peso/InMemoryRegistroPesoRepository';
import { renderHook } from '../../../test/renderHook';

import { usePesoController } from './usePesoController';

vi.mock('expo-sqlite', () => ({}));
vi.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'pt-BR' }] }));

const dia = (atras: number) => new Date(Date.now() - atras * 24 * 60 * 60 * 1000);

async function cenario(
  pesosDoPersonal: () => Promise<{ id: string; dataRegistro: string; pesoKg: number }[]>,
  aoMudarConta?: (ouvinte: () => void) => () => void,
) {
  const repository = new InMemoryRegistroPesoRepository();
  await repository.save(RegistroPeso.create({ id: 'a', pesoKg: 80, dataRegistro: dia(4) }));
  await repository.save(RegistroPeso.create({ id: 'b', pesoKg: 81, dataRegistro: dia(1) }));
  const logger = { info: vi.fn(), error: vi.fn() };
  const hook = await renderHook(() => usePesoController({
    registrarPeso: new RegistrarPesoUseCase({ registroPesoRepository: repository, idGenerator: () => 'novo', now: () => new Date() }),
    listRegistrosPeso: new ListRegistrosPesoUseCase(repository),
    deleteRegistroPeso: new DeleteRegistroPesoUseCase(repository),
    updateRegistroPeso: new UpdateRegistroPesoUseCase({ registroPesoRepository: repository, now: () => new Date() }),
    pesosDoPersonal,
    aoMudarConta,
    logger,
  }));
  await act(async () => { await Promise.resolve(); });
  return { hook, repository, logger };
}

describe('usePesoController — pesos das avaliações do personal', () => {
  it('entram na lista e no gráfico na ordem da data, marcados e só para leitura', async () => {
    const { hook, repository } = await cenario(async () => [{ id: 'avaliacao:x', dataRegistro: dia(2).toISOString(), pesoKg: 79 }]);
    const cards = hook.result.current.viewModel.cards;
    expect(cards.map((c) => [c.id, c.peso, c.somenteLeitura ?? false, c.observacao])).toEqual([
      ['b', '81 kg', false, null], ['avaliacao:x', '79 kg', true, 'Avaliação do personal'], ['a', '80 kg', false, null],
    ]);
    // A diferença de cada linha é contra a pesagem anterior da linha do tempo, seja de quem for.
    expect(cards.map((c) => c.delta)).toEqual(['+2 kg', '-1 kg', null]);
    expect(hook.result.current.evolucao?.chartPoints.map((p) => p.pesoKg)).toEqual([80, 79, 81]);

    // Não dá para abrir a edição de uma linha do personal, e nada foi copiado para o registro do aluno.
    await act(async () => { hook.result.current.onStartEdit?.('avaliacao:x'); });
    expect(hook.result.current.editingId).toBeNull();
    expect(await repository.list()).toHaveLength(2);
  });

  it('troca de conta tira da tela os pesos da conta anterior e relê os da nova', async () => {
    let avisar = () => undefined as void;
    const consulta = vi.fn()
      .mockResolvedValueOnce([{ id: 'avaliacao:x', dataRegistro: dia(2).toISOString(), pesoKg: 79 }])
      .mockResolvedValueOnce([]);
    const { hook } = await cenario(consulta, (ouvinte) => { avisar = ouvinte; return () => undefined; });
    expect(hook.result.current.viewModel.cards.map((c) => c.id)).toEqual(['b', 'avaliacao:x', 'a']);
    await act(async () => { avisar(); await Promise.resolve(); });
    expect(hook.result.current.viewModel.cards.map((c) => c.id)).toEqual(['b', 'a']);
    expect(consulta).toHaveBeenCalledTimes(2);
  });

  it('se a consulta falha, a tela mostra só o registro do aluno, sem mensagem de erro', async () => {
    const { hook, logger } = await cenario(async () => { throw new Error('sem rede'); });
    expect(hook.result.current.viewModel.cards.map((c) => c.id)).toEqual(['b', 'a']);
    expect(hook.result.current.errorMessage).toBeNull();
    expect(logger.error).toHaveBeenCalledWith('peso.do_personal_failed', expect.any(Error));
  });
});
