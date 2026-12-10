import { BadRequestException, NotFoundException, StreamableFile } from '@nestjs/common';

import type { PrismaService } from '../prisma/prisma.service';
import type { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { PecasDivulgacaoController } from './pecas-divulgacao.controller';
import { PecasDivulgacaoService } from './pecas-divulgacao.service';

const criadaEm = new Date('2026-01-11T00:00:00Z');
const snapshot = { exercicio: 'Supino', inicio: '2026-01-01', fim: '2026-01-31', cargas: [
  { data: '2026-01-03', cargaMaximaKg: 80 }, { data: '2026-01-10', cargaMaximaKg: 120 },
] };
const canal = (nome: string, aceitoEm: Date | null = null) => ({ id: `canal-${nome}`, nome, chave: nome.toLowerCase(), aceitoEm });
const pecaDb = (canais = [canal('Instagram')], revogadaEm: Date | null = null) => ({ id: 'peca', snapshot, criadaEm, revogadaEm, canais });
const sessao = (dia: string, cargas: (number | null)[], proprio = false) => ({
  concluidaEm: new Date(`${dia}T11:00:00Z`),
  ficha: { exercicios: [{ nome: 'Supino', proprio }] },
  registros: cargas.map((cargaKg) => ({ cargaKg })),
});
const entrada = { vinculoId: 'vinculo', exercicioId: 'ex', inicio: '2026-01-01', fim: '2026-01-31', canais: ['Instagram'] };

function simular() {
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([{ id: 'peca', vinculoId: 'vinculo', personalId: 'personal' }]),
    sessaoPrescrita: { findMany: jest.fn().mockResolvedValue([sessao('2026-01-03', [60, 80]), sessao('2026-01-10', [120, null])]) },
    user: { findMany: jest.fn().mockResolvedValue([{ name: 'Ana Aluna' }, { name: null }]) },
    pecaDivulgacao: {
      create: jest.fn().mockResolvedValue(pecaDb()), findMany: jest.fn().mockResolvedValue([pecaDb()]),
      findUniqueOrThrow: jest.fn().mockResolvedValue(pecaDb()), findFirst: jest.fn().mockResolvedValue({ snapshot }),
    },
    canalPecaDivulgacao: {
      upsert: jest.fn(), update: jest.fn(),
      findMany: jest.fn().mockResolvedValue([canal('Instagram'), canal('Site', criadaEm)]),
    },
  };
  const prisma = { ...tx, $transaction: jest.fn((callback: (cliente: typeof tx) => unknown) => callback(tx)) };
  const vinculos = { exigirAcompanhamentoDoPersonal: jest.fn().mockResolvedValue({ personalId: 'personal', alunoId: 'aluno' }) };
  const service = new PecasDivulgacaoService(prisma as unknown as PrismaService, vinculos as unknown as VinculoAcompanhamentoPolicy);
  return { tx, vinculos, service, controller: new PecasDivulgacaoController(service) };
}

describe('Peças de divulgação', () => {
  it('congela o snapshot com a maior carga válida por sessão e canais pendentes', async () => {
    const { controller, tx, vinculos } = simular();
    await expect(controller.criar({ id: 'personal' }, entrada)).resolves.toEqual({
      id: 'peca', snapshot, criadaEm: criadaEm.toISOString(), revogadaEm: null,
      canais: [{ nome: 'Instagram', estado: 'pendente', aceitoEm: null }],
    });
    expect(vinculos.exigirAcompanhamentoDoPersonal).toHaveBeenCalledWith(tx, 'personal', 'vinculo', 'atendimento');
    const { data } = tx.pecaDivulgacao.create.mock.calls[0][0];
    expect(data).toMatchObject({ personalId: 'personal', alunoId: 'aluno', snapshot: { exercicio: 'Supino', cargas: snapshot.cargas } });
    expect(data.canais.create).toEqual([expect.objectContaining({ nome: 'Instagram', chave: 'instagram' })]);
  });

  it('exige título seguro para exercício próprio e o confronta com os nomes do vínculo', async () => {
    const { controller, tx } = simular();
    tx.sessaoPrescrita.findMany.mockResolvedValue([sessao('2026-01-03', [10], true)]);
    await expect(controller.criar({ id: 'personal' }, entrada)).rejects.toThrow(BadRequestException);
    await expect(controller.criar({ id: 'personal' }, { ...entrada, tituloDivulgacao: ' ana  ALUNA ' })).rejects.toThrow(/identificar/);
    await controller.criar({ id: 'personal' }, { ...entrada, tituloDivulgacao: '  Remada   unilateral ' });
    expect(tx.pecaDivulgacao.create.mock.calls[0][0].data.snapshot.exercicio).toBe('Remada unilateral');
  });

  it('recusa período sem sessões ou sem cargas válidas', async () => {
    const { controller, tx } = simular();
    tx.sessaoPrescrita.findMany.mockResolvedValueOnce([]);
    await expect(controller.criar({ id: 'personal' }, entrada)).rejects.toThrow(/evolução/);
    tx.sessaoPrescrita.findMany.mockResolvedValueOnce([sessao('2026-01-03', [null, -1])]);
    await expect(controller.criar({ id: 'personal' }, entrada)).rejects.toThrow(/cargas válidas/);
  });

  it('lista as peças pelo papel da conta autenticada', async () => {
    const { controller, tx } = simular();
    await controller.listarAluno({ id: 'aluno' });
    await controller.listarPersonal({ id: 'personal' });
    expect(tx.pecaDivulgacao.findMany.mock.calls.map(([consulta]) => consulta.where)).toEqual([{ alunoId: 'aluno' }, { personalId: 'personal' }]);
  });

  it('propõe canais novos sem tocar nos existentes e recusa peça revogada ou alheia', async () => {
    const { controller, tx } = simular();
    await controller.propor({ id: 'personal' }, 'peca', { canais: ['TikTok'] });
    expect(tx.canalPecaDivulgacao.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { pecaId_chave: { pecaId: 'peca', chave: 'tiktok' } }, update: {},
    }));
    tx.$queryRaw.mockResolvedValueOnce([{ vinculoId: 'vinculo' }]).mockResolvedValueOnce([]);
    await expect(controller.propor({ id: 'personal' }, 'peca', { canais: ['Blog'] })).rejects.toThrow(NotFoundException);
    tx.$queryRaw.mockResolvedValueOnce([]);
    await expect(controller.propor({ id: 'personal' }, 'peca', { canais: ['Blog'] })).rejects.toThrow(NotFoundException);
  });

  it('grava só os aceites ainda pendentes, pelo aluno, e recusa canal não proposto ou vínculo encerrado', async () => {
    const { controller, tx } = simular();
    await controller.aprovar({ id: 'aluno' }, 'peca', { canais: ['Instagram', 'Site'] });
    expect(tx.canalPecaDivulgacao.update).toHaveBeenCalledTimes(1);
    expect(tx.canalPecaDivulgacao.update).toHaveBeenCalledWith({
      where: { id: 'canal-Instagram' }, data: { aceitoEm: expect.any(Date), aceitoPorId: 'aluno' },
    });
    await expect(controller.aprovar({ id: 'aluno' }, 'peca', { canais: ['Blog'] })).rejects.toThrow(NotFoundException);
    tx.$queryRaw.mockResolvedValueOnce([{ id: 'peca', vinculoId: 'vinculo', personalId: 'personal' }]).mockResolvedValueOnce([]);
    await expect(controller.aprovar({ id: 'aluno' }, 'peca', { canais: ['Instagram'] })).rejects.toThrow(NotFoundException);
    tx.$queryRaw.mockResolvedValueOnce([]);
    await expect(controller.aprovar({ id: 'aluno' }, 'peca', { canais: ['Instagram'] })).rejects.toThrow(NotFoundException);
    tx.$queryRaw.mockResolvedValueOnce([{ id: 'peca' }]).mockResolvedValueOnce([{ id: 'vinculo' }]).mockResolvedValueOnce([]);
    await expect(controller.aprovar({ id: 'aluno' }, 'peca', { canais: ['Instagram'] })).rejects.toThrow(NotFoundException);
  });

  it('gera o SVG do snapshot autorizado com barras proporcionais à maior carga', async () => {
    const { controller, service, tx } = simular();
    await expect(controller.baixar({ id: 'personal' }, 'peca', 'Instagram')).resolves.toBeInstanceOf(StreamableFile);
    const svg = (await service.baixar('personal', 'peca', 'instagram')).toString('utf8');
    expect([...svg.matchAll(/height="(\d+)" rx="3"/g)].map(([, altura]) => Number(altura))).toEqual([100, 150]);
    expect(svg).toContain('120 kg');
    expect(svg).not.toMatch(/<script|href=/);
    await expect(service.baixar('personal', 'peca', undefined)).rejects.toThrow(BadRequestException);
    tx.pecaDivulgacao.findFirst.mockResolvedValueOnce(null);
    await expect(service.baixar('personal', 'peca', 'Site')).rejects.toThrow(NotFoundException);
    tx.$queryRaw.mockResolvedValueOnce([]);
    await expect(service.baixar('personal', 'peca', 'Instagram')).rejects.toThrow(NotFoundException);
  });

  it('limita a largura do SVG e rotula só as pontas quando há muitas sessões', async () => {
    const { service, tx } = simular();
    const muitas = Array.from({ length: 60 }, (_, i) => ({ data: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`, cargaMaximaKg: i }));
    tx.pecaDivulgacao.findFirst.mockResolvedValueOnce({ snapshot: { ...snapshot, cargas: muitas } });
    const svg = (await service.baixar('personal', 'peca', 'Instagram')).toString('utf8');
    expect(svg).toContain('width="1200"');
    expect(svg.match(/ kg<\/text>/g)).toHaveLength(2);
  });
});
