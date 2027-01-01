import { describe, expect, it } from 'vitest';

import { SessaoTreino } from '../../../domain/sessoes/entities/SessaoTreino';
import type { TransactionPort } from '../../../domain/shared/ports/TransactionPort';
import { InMemorySessaoTreinoRepository } from '../../../infrastructure/sessoes/InMemorySessaoTreinoRepository';

import { FinalizarSessaoUseCase } from './FinalizarSessaoUseCase';

/** #310 item 7: o envio ao personal fala com a rede; dentro da transação ele seguraria a fila do banco. */
describe('FinalizarSessaoUseCase e a transação', () => {
  it('envia o resumo só depois de a transação fechar', async () => {
    const repo = new InMemorySessaoTreinoRepository();
    await repo.save(SessaoTreino.create({ id: 's1', treinoId: 't1', treinoNomeSnapshot: 'A', dataHoraInicio: new Date('2027-01-01T10:00:00.000Z') }));
    let aberta = false;
    const database: TransactionPort = {
      withTransaction: async (fn) => {
        aberta = true;
        try { return await fn(); } finally { aberta = false; }
      },
    };
    const abertaNoEnvio: boolean[] = [];

    await new FinalizarSessaoUseCase({
      sessaoTreinoRepository: repo,
      now: () => new Date('2027-01-01T11:00:00.000Z'),
      database,
      aoFinalizar: async () => { abertaNoEnvio.push(aberta); },
    }).execute('s1');

    expect(abertaNoEnvio).toEqual([false]);
  });
});
