import type { AssinaturaProfissionalService } from './assinatura-profissional.service';
import { BlocosAdicionaisWorker } from './blocos-adicionais.worker';

function montar(reaplicar: jest.Mock = jest.fn(() => Promise.resolve())) {
  const worker = new BlocosAdicionaisWorker({ reaplicarCapacidadesVencidas: reaplicar } as unknown as AssinaturaProfissionalService);
  const erros = jest.spyOn(worker['logger'], 'error').mockImplementation(() => undefined);
  return { worker, reaplicar, erros };
}

describe('BlocosAdicionaisWorker', () => {
  afterEach(() => jest.useRealTimers());

  it('varre ao iniciar e a cada intervalo, e para ao encerrar o módulo', async () => {
    jest.useFakeTimers();
    const { worker, reaplicar } = montar();
    worker.onModuleInit();
    await jest.advanceTimersByTimeAsync(0);
    expect(reaplicar).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(60_000);
    expect(reaplicar).toHaveBeenCalledTimes(2);

    worker.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(180_000);
    expect(reaplicar).toHaveBeenCalledTimes(2);
  });

  it('encerrar sem ter iniciado não falha', () => {
    expect(() => montar().worker.onModuleDestroy()).not.toThrow();
  });

  it('não sobrepõe duas varreduras', async () => {
    let liberar!: () => void;
    const { worker, reaplicar } = montar(jest.fn(() => new Promise<void>((resolve) => { liberar = resolve; })));
    const primeira = worker.executar();
    await worker.executar();
    expect(reaplicar).toHaveBeenCalledTimes(1);

    liberar();
    await primeira;
    const seguinte = worker.executar();
    expect(reaplicar).toHaveBeenCalledTimes(2);
    liberar();
    await seguinte;
  });

  it('registra a falha e volta a varrer na execução seguinte', async () => {
    const { worker, reaplicar, erros } = montar(jest.fn().mockRejectedValueOnce(new Error('banco fora do ar')).mockResolvedValue(undefined));
    await expect(worker.executar()).resolves.toBeUndefined();
    expect(erros).toHaveBeenCalledTimes(1);

    await worker.executar();
    expect(reaplicar).toHaveBeenCalledTimes(2);
  });
});
