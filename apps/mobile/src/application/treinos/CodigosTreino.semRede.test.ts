import { describe, expect, it, vi } from 'vitest';

import { CodigosTreino } from './CodigosTreino';

it('a falta de rede do fetch do Expo (um Error, não TypeError) vira "sem internet"', async () => {
  const semRede = vi.fn().mockRejectedValue(new Error('fetch failed: Unable to resolve host "api.exemplo"'));
  const codigos = new CodigosTreino({
    exportarTreino: { execute: vi.fn() }, contaAtual: () => 'conta', garantirConta: async () => 'conta',
    api: () => ({ gerar: semRede, listar: semRede, abrir: semRede, cancelar: semRede }),
  });
  await expect(codigos.listar()).rejects.toMatchObject({ motivo: 'sem_internet' });
});

describe('controle', () => {
  it('outro erro continua "falha"', async () => {
    const quebrou = vi.fn().mockRejectedValue(new Error('outro'));
    const codigos = new CodigosTreino({
      exportarTreino: { execute: vi.fn() }, contaAtual: () => 'conta', garantirConta: async () => 'conta',
      api: () => ({ gerar: quebrou, listar: quebrou, abrir: quebrou, cancelar: quebrou }),
    });
    await expect(codigos.listar()).rejects.toMatchObject({ motivo: 'falha' });
  });
});
