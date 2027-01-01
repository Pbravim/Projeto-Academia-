import { expect, it, vi } from 'vitest';

import { criarSituacaoDoPersonal } from './SituacaoDoPersonal';

it.each([
  ['a falta de rede do fetch do Expo não é registrada como erro', 'fetch failed: Unable to resolve host "api.exemplo"', 0],
  ['outro erro é registrado', 'resposta inválida', 1],
])('%s', async (_caso, mensagem, registros) => {
  const registrarErro = vi.fn();
  const vinculos = vi.fn(async () => { throw new Error(mensagem); });
  const situacao = criarSituacaoDoPersonal({
    contaAtual: () => 'conta', aoMudarConta: () => () => undefined, vinculos, temFichas: async () => false,
    guardado: { ler: async () => null, gravar: async () => undefined }, registrarErro,
  });
  const parar = situacao.acompanhar(() => undefined);
  await vi.waitFor(() => expect(vinculos).toHaveBeenCalled());
  await new Promise((resolve) => { setTimeout(resolve, 0); });
  expect(registrarErro).toHaveBeenCalledTimes(registros);
  parar();
});
