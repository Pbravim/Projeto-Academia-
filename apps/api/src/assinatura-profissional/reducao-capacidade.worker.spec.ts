import type { ReducaoCapacidadeService } from './reducao-capacidade.service';
import { ReducaoCapacidadeWorker } from './reducao-capacidade.worker';

function montar(reativar: jest.Mock = jest.fn(() => Promise.resolve())) {
  const worker = new ReducaoCapacidadeWorker({ reativarPendentes: reativar } as unknown as ReducaoCapacidadeService);
  const erros = jest.spyOn(worker['logger'], 'error').mockImplementation(() => undefined);
  return { worker, reativar, erros };
}

describe('ReducaoCapacidadeWorker', () => {
  afterEach(() => jest.useRealTimers());

  it('varre ao iniciar e a cada intervalo, e para ao encerrar o módulo', async () => {
    jest.useFakeTimers();
    const { worker, reativar } = montar();
    worker.onModuleInit();
    await jest.advanceTimersByTimeAsync(0);
    expect(reativar).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(60_000);
    expect(reativar).toHaveBeenCalledTimes(2);

    worker.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(180_000);
    expect(reativar).toHaveBeenCalledTimes(2);
  });

  it('encerrar sem ter iniciado não falha', () => {
    expect(() => montar().worker.onModuleDestroy()).not.toThrow();
  });

  it('não sobrepõe duas varreduras', async () => {
    let liberar!: () => void;
    const { worker, reativar } = montar(jest.fn(() => new Promise<void>((resolve) => { liberar = resolve; })));
    const primeira = worker.executar();
    await worker.executar();
    expect(reativar).toHaveBeenCalledTimes(1);

    liberar();
    await primeira;
    const seguinte = worker.executar();
    expect(reativar).toHaveBeenCalledTimes(2);
    liberar();
    await seguinte;
  });

  it('registra a falha e volta a varrer na execução seguinte', async () => {
    const { worker, reativar, erros } = montar(jest.fn().mockRejectedValueOnce(new Error('banco fora do ar')).mockResolvedValue(undefined));
    await expect(worker.executar()).resolves.toBeUndefined();
    expect(erros).toHaveBeenCalledTimes(1);

    await worker.executar();
    expect(reativar).toHaveBeenCalledTimes(2);
  });
});
