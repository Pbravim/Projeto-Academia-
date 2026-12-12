import { NotFoundException } from '@nestjs/common';

import type { PrismaService } from '../prisma/prisma.service';
import type { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { PecasDivulgacaoController } from './pecas-divulgacao.controller';
import { EVENTO_PECA_REVOGADA, PecasDivulgacaoService } from './pecas-divulgacao.service';

const criadaEm = new Date('2026-01-11T00:00:00Z');
const revogadaEm = new Date('2026-02-01T00:00:00Z');
const snapshot = { exercicio: 'Supino', inicio: '2026-01-01', fim: '2026-01-31', cargas: [{ data: '2026-01-03', cargaMaximaKg: 80 }] };
const pecaDb = { id: 'peca', snapshot, criadaEm, revogadaEm, canais: [{ id: 'c', nome: 'Instagram', chave: 'instagram', aceitoEm: criadaEm }] };

function simular(travada: { revogadaEm: Date | null }[], ref = [{ vinculoId: 'vinculo', personalId: 'personal' }]) {
  const tx = {
    $queryRaw: jest.fn().mockResolvedValueOnce(ref).mockResolvedValueOnce([]).mockResolvedValueOnce(travada),
    $executeRaw: jest.fn().mockResolvedValue(1),
    pecaDivulgacao: { findUniqueOrThrow: jest.fn().mockResolvedValue(pecaDb) },
  };
  const prisma = { $transaction: jest.fn((callback: (cliente: typeof tx) => unknown, opcoes: unknown) => { void opcoes; return callback(tx); }) };
  const service = new PecasDivulgacaoService(prisma as unknown as PrismaService, {} as VinculoAcompanhamentoPolicy);
  return { tx, prisma, controller: new PecasDivulgacaoController(service) };
}

// Locks, atomicidade e unicidade do aviso são provados contra o PostgreSQL em test/pecas-divulgacao-revogacao.e2e-spec.ts;
// aqui ficam só as decisões do serviço: quem é autorizado, quando escreve e para quem vai o aviso.
describe('Revogação de peça de divulgação', () => {
  it('na primeira revogação grava a autoria do aluno e avisa o personal da peça', async () => {
    const { controller, tx, prisma } = simular([{ revogadaEm: null }]);
    await expect(controller.revogar({ id: 'aluno' }, 'peca')).resolves.toMatchObject({ id: 'peca', revogadaEm: revogadaEm.toISOString() });
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'ReadCommitted' });
    expect(tx.$queryRaw.mock.calls[0].slice(1)).toEqual(['peca', 'aluno']);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
    expect(tx.$executeRaw.mock.calls[0].slice(1)).toEqual(['aluno', 'peca']);
    expect(tx.$executeRaw.mock.calls[1].slice(2)).toEqual(['personal', EVENTO_PECA_REVOGADA, 'peca']);
  });

  it('em replay devolve o estado gravado sem nova escrita nem novo aviso', async () => {
    const { controller, tx } = simular([{ revogadaEm }]);
    await expect(controller.revogar({ id: 'aluno' }, 'peca')).resolves.toMatchObject({ revogadaEm: revogadaEm.toISOString() });
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('responde 404 para peça de outra conta, sem travar nem escrever', async () => {
    const { controller, tx } = simular([{ revogadaEm: null }], []);
    await expect(controller.revogar({ id: 'personal' }, 'peca')).rejects.toThrow(NotFoundException);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it('responde 404 se a peça sumir entre a leitura e o lock', async () => {
    const { controller, tx } = simular([]);
    await expect(controller.revogar({ id: 'aluno' }, 'peca')).rejects.toThrow(NotFoundException);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
});
