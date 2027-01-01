import type { PrismaService } from '../prisma/prisma.service';

import { VinculoAcompanhamentoService } from './vinculo-acompanhamento.service';

const par = { alunoId: 'aluna', personalId: 'personal' };
const aberto = {
  id: 'vinculo', ...par, iniciadoEm: new Date('2026-11-25T16:00:00Z'), encerradoEm: null, encerradoPorId: null,
  nomeAlunoAoEncerrar: null, nomePersonalAoEncerrar: null,
  aluno: { name: 'Maria' }, personal: { name: 'Ana', cadastroProfissional: { nome: 'Ana' } },
};
const fechado = { ...aberto, encerradoEm: new Date('2026-11-26T16:00:00Z'), encerradoPorId: par.alunoId };

function setup() {
  const tx = {
    $executeRaw: jest.fn().mockResolvedValue(1),
    $queryRaw: jest.fn().mockResolvedValue([par]),
    vinculoAcompanhamento: { findUnique: jest.fn(), findUniqueOrThrow: jest.fn().mockResolvedValue(fechado) },
  };
  const prisma = { ...tx, $transaction: (callback: (db: typeof tx) => unknown) => callback(tx) };
  return { service: new VinculoAcompanhamentoService(prisma as unknown as PrismaService), tx };
}
const comandos = (tx: { $executeRaw: jest.Mock }) => tx.$executeRaw.mock.calls.map(([sql]) => (sql as string[]).join('?'));

describe('Encerrar o vínculo e o relatório do ciclo', () => {
  it('o comando que encerra o vínculo apaga o compartilhamento do relatório do ciclo desse vínculo', async () => {
    const { service, tx } = setup();
    tx.vinculoAcompanhamento.findUnique.mockResolvedValueOnce(par).mockResolvedValueOnce(aberto);
    await service.encerrar(par.alunoId, 'aluno', aberto.id);
    const encerra = comandos(tx).find((sql) => sql.includes('SET encerrado_em = clock_timestamp()'));
    expect(encerra).toContain('RETURNING id');
    expect(encerra).toContain('DELETE FROM compartilhamentos_relatorio_ciclo WHERE vinculo_id IN (SELECT id FROM encerrado)');
  });

  it('vínculo que já estava encerrado não dispara nada de novo', async () => {
    const { service, tx } = setup();
    tx.vinculoAcompanhamento.findUnique.mockResolvedValueOnce(par).mockResolvedValueOnce(fechado);
    await service.encerrar(par.alunoId, 'aluno', aberto.id);
    expect(comandos(tx).some((sql) => sql.includes('compartilhamentos_relatorio_ciclo'))).toBe(false);
  });
});
