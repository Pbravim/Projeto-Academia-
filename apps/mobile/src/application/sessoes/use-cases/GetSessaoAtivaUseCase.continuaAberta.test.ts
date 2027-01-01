import { expect, it } from 'vitest';

import { SessaoTreino } from '../../../domain/sessoes/entities/SessaoTreino';
import { InMemorySessaoTreinoRepository } from '../../../infrastructure/sessoes/InMemorySessaoTreinoRepository';

import { GetSessaoAtivaUseCase } from './GetSessaoAtivaUseCase';

it('diz se aquela sessão continua aberta, mesmo com outra mais nova', async () => {
  const repo = new InMemorySessaoTreinoRepository();
  const criar = (id: string, hora: number) => SessaoTreino.create({
    id, treinoId: 't1', treinoNomeSnapshot: 'Treino A', dataHoraInicio: new Date(Date.UTC(2026, 0, 1, hora)),
  });
  const antiga = criar('antiga', 10);
  await repo.save(antiga);
  await repo.save(criar('nova', 12));
  const useCase = new GetSessaoAtivaUseCase(repo);
  expect(await useCase.continuaAberta('antiga')).toBe(true);
  await repo.save(antiga.cancelar());
  expect(await useCase.continuaAberta('antiga')).toBe(false);
  expect(await useCase.continuaAberta('apagada')).toBe(false);
});
