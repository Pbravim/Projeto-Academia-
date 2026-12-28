import { describe, expect, it, vi } from 'vitest';

import { ListRegistrosPesoUseCase } from '../../../application/peso/use-cases/ListRegistrosPesoUseCase';
import { RegistroPeso } from '../../../domain/peso/entities/RegistroPeso';
import { InMemoryRegistroPesoRepository } from '../../../infrastructure/peso/InMemoryRegistroPesoRepository';
import { renderHook } from '../../../test/renderHook';

import { type PesoResumoDependencies, usePesoResumo } from './usePesoResumo';

vi.mock('expo-sqlite', () => ({}));
vi.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'pt-BR' }] }));

const ontem = new Date(Date.now() - 24 * 60 * 60 * 1000);

function dependencias() {
  const repository = new InMemoryRegistroPesoRepository();
  const logger = { info: vi.fn(), error: vi.fn() };
  const deps: PesoResumoDependencies = { listRegistrosPeso: new ListRegistrosPesoUseCase(repository), logger };
  return { repository, logger, deps };
}

describe('usePesoResumo', () => {
  it('sem dependências não carrega nada e o cartão não aparece', async () => {
    const hook = await renderHook(() => usePesoResumo(undefined));
    expect(hook.result.current).toBeUndefined();
  });

  it('carrega pelo use case real: vazio vira resumo sem peso; com registro mostra o peso atual', async () => {
    const { repository, deps } = dependencias();
    const vazio = await renderHook(() => usePesoResumo(deps));
    expect(vazio.result.current).toEqual({ pesoAtual: null, mediaMovel: null, variacao: null });

    await repository.save(RegistroPeso.create({ id: 'a', pesoKg: 80, dataRegistro: ontem }));
    const comRegistro = await renderHook(() => usePesoResumo(deps));
    expect(comRegistro.result.current?.pesoAtual).toBe('80 kg');
  });

  it('recarrega quando volta a ficar ativo, e não carrega enquanto está inativo', async () => {
    const { repository, deps } = dependencias();
    let ativo = false;
    const hook = await renderHook(() => usePesoResumo(deps, ativo));
    expect(hook.result.current).toBeUndefined();

    ativo = true;
    await hook.rerender();
    expect(hook.result.current?.pesoAtual).toBeNull();

    await repository.save(RegistroPeso.create({ id: 'a', pesoKg: 77, dataRegistro: ontem }));
    ativo = false;
    await hook.rerender();
    ativo = true;
    await hook.rerender();
    expect(hook.result.current?.pesoAtual).toBe('77 kg');
  });

  it('falha na leitura é registrada e o cartão continua oculto', async () => {
    const { logger } = dependencias();
    const erro = new Error('db');
    const deps = { listRegistrosPeso: { execute: vi.fn(async () => { throw erro; }) } as never, logger };
    const hook = await renderHook(() => usePesoResumo(deps));
    expect(hook.result.current).toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith('peso.resumo_load_failed', erro);
  });
});
