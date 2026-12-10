import type { FilaConviteAcompanhamentoService } from './fila-convite-acompanhamento.service';
import { FilaConviteAcompanhamentoWorker } from './fila-convite-acompanhamento.worker';

it('captura uma falha da consulta inicial e permite que a próxima execução recupere a fila', async () => {
  const fila = { reconciliarPendente: jest.fn().mockRejectedValueOnce(new Error('falha inicial')).mockResolvedValueOnce(undefined) };
  const worker = new FilaConviteAcompanhamentoWorker(fila as unknown as FilaConviteAcompanhamentoService);
  const executar = (worker as unknown as { executar(): Promise<void> }).executar.bind(worker);

  await expect(executar()).resolves.toBeUndefined();
  await expect(executar()).resolves.toBeUndefined();
  expect(fila.reconciliarPendente).toHaveBeenCalledTimes(2);
});
