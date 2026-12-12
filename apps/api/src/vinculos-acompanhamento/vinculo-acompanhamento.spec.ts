import type { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import type { PrismaService } from '../prisma/prisma.service';

import { VinculoAcompanhamentoController } from './vinculo-acompanhamento.controller';
import { VinculoAcompanhamentoPolicy } from './vinculo-acompanhamento.policy';
import { VinculoAcompanhamentoService } from './vinculo-acompanhamento.service';

const par = { alunoId: 'aluna', personalId: 'personal' };
const iniciadoEm = new Date('2026-11-25T16:00:00Z');
const encerradoEm = new Date('2026-11-26T16:00:00Z');
const aberto = {
  id: 'vinculo', ...par, iniciadoEm, encerradoEm: null, encerradoPorId: null,
  nomeAlunoAoEncerrar: null, nomePersonalAoEncerrar: null,
  aluno: { name: 'Maria' }, personal: { name: 'Outro nome', cadastroProfissional: { nome: 'Ana' } },
};
const fechado = {
  ...aberto, encerradoEm, encerradoPorId: par.personalId,
  nomeAlunoAoEncerrar: aberto.aluno.name, nomePersonalAoEncerrar: 'Nome congelado',
};

function setup() {
  const tx = {
    $executeRaw: jest.fn().mockResolvedValue(1),
    $queryRaw: jest.fn().mockResolvedValue([par]),
    vinculoAcompanhamento: {
      findMany: jest.fn().mockResolvedValue([aberto, fechado]),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn().mockResolvedValue(fechado),
      findFirst: jest.fn().mockResolvedValue({ personalId: par.personalId }),
    },
  };
  const prisma = { ...tx, $transaction: (callback: (db: typeof tx) => unknown) => callback(tx) };
  const piloto = { exigirAcesso: jest.fn(), exigirAtendimento: jest.fn() };
  const service = new VinculoAcompanhamentoService(prisma as unknown as PrismaService);
  return {
    controller: new VinculoAcompanhamentoController(service, { reconciliar: jest.fn() } as never), tx, piloto,
    policy: new VinculoAcompanhamentoPolicy(piloto as unknown as PilotoProfissionalService),
  };
}

describe('Registro de vínculo de acompanhamento', () => {
  it('lista pelo papel da sessão e projeta o nome da outra parte', async () => {
    const { controller, tx } = setup();
    const { findMany } = tx.vinculoAcompanhamento;
    await expect(controller.consultar({ id: par.alunoId }, 'aluno')).resolves.toEqual([
      {
        id: aberto.id, papel: 'aluno', nome: 'Ana', estado: 'ativo',
        iniciadoEm: iniciadoEm.toISOString(), encerradoEm: null, encerradoPor: null,
      },
      {
        id: fechado.id, papel: 'aluno', nome: 'Nome congelado', estado: 'encerrado',
        iniciadoEm: iniciadoEm.toISOString(), encerradoEm: encerradoEm.toISOString(), encerradoPor: 'personal',
      },
    ]);
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { alunoId: par.alunoId } }));
    await expect(controller.consultar({ id: par.personalId }, 'personal')).resolves.toEqual([
      expect.objectContaining({ nome: 'Maria', papel: 'personal', estado: 'ativo' }),
      expect.objectContaining({ nome: 'Maria', estado: 'encerrado' }),
    ]);
    expect(findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { personalId: par.personalId } }));
  });

  it('registra a data e a autoria uma vez, dentro do lock do par e do vínculo', async () => {
    const { controller, tx } = setup();
    const { findUnique } = tx.vinculoAcompanhamento;
    findUnique.mockResolvedValueOnce(par).mockResolvedValueOnce(aberto)
      .mockResolvedValueOnce(par).mockResolvedValueOnce(fechado);
    const resultado = await controller.encerrar({ id: par.personalId }, 'personal', aberto.id);
    expect(resultado).toMatchObject({ encerradoPor: 'personal', encerradoEm: encerradoEm.toISOString() });
    const [sql, autor, nomePersonal, nomeAluno, id] = tx.$executeRaw.mock.calls[1];
    expect(sql.join('')).toContain('SET encerrado_em = clock_timestamp()');
    expect([autor, nomePersonal, nomeAluno, id]).toEqual([par.personalId, 'Ana', 'Maria', aberto.id]);
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.$executeRaw.mock.invocationCallOrder[1]);
    await expect(controller.encerrar({ id: par.alunoId }, 'aluno', aberto.id)).resolves.toMatchObject({
      encerradoPor: 'personal', encerradoEm: encerradoEm.toISOString(),
    });
    expect(tx.$executeRaw).toHaveBeenCalledTimes(3);
  });

  it('retorna 404 sem alterar vínculo inexistente ou pertencente a outro papel', async () => {
    const { controller, tx } = setup();
    const { findUnique } = tx.vinculoAcompanhamento;
    findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(par).mockResolvedValueOnce(null);
    await expect(controller.encerrar({ id: par.alunoId }, 'personal', aberto.id)).rejects.toMatchObject({ status: 404 });
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    await expect(controller.encerrar({ id: par.alunoId }, 'aluno', aberto.id)).rejects.toMatchObject({ status: 404 });
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
  });
});

describe('Gate de acompanhamento do personal', () => {
  it.each(['consulta', 'atendimento'] as const)('aplica %s e mantém lock no vínculo ativo do personal', async (operacao) => {
    const { policy, piloto, tx } = setup();
    const db = tx as never;
    await expect(policy.exigirAcompanhamentoDoPersonal(db, par.personalId, aberto.id, operacao)).resolves.toEqual(par);
    const exigir = operacao === 'consulta' ? piloto.exigirAcesso : piloto.exigirAtendimento;
    expect(exigir).toHaveBeenCalledWith(par.personalId, db);
    expect(exigir.mock.invocationCallOrder[0]).toBeLessThan(tx.$queryRaw.mock.invocationCallOrder[0]);
    const [sql, id, personal] = tx.$queryRaw.mock.calls[0];
    expect(sql.join('')).toContain('encerrado_em IS NULL\n      FOR SHARE');
    expect([id, personal]).toEqual([aberto.id, par.personalId]);
    tx.$queryRaw.mockResolvedValueOnce([]);
    await expect(policy.exigirAcompanhamentoDoPersonal(db, par.personalId, aberto.id, operacao)).rejects.toMatchObject({ status: 404 });
  });
});
