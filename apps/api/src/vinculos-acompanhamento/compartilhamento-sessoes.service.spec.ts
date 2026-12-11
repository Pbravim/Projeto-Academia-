import { BadRequestException, NotFoundException } from '@nestjs/common';

import type { PrismaService } from '../prisma/prisma.service';

import { CompartilhamentoSessoesService } from './compartilhamento-sessoes.service';
import type { VinculoAcompanhamentoPolicy } from './vinculo-acompanhamento.policy';

const periodoId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const retornoId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const sessaoId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const revogadoEm = new Date('2026-12-06T10:00:00.000Z');
const cursor = (valor: unknown) => Buffer.from(JSON.stringify(valor)).toString('base64url');

function concessao(extra: Record<string, unknown> = {}) {
  return {
    id: periodoId, vinculoId: 'v-1', inicio: new Date('2026-12-01T00:00:00.000Z'), fim: new Date('2026-12-05T00:00:00.000Z'),
    fuso: 'America/Sao_Paulo', inicioUtc: new Date('2026-12-01T03:00:00.000Z'), fimUtc: new Date('2026-12-06T03:00:00.000Z'),
    revogadoEm: null as Date | null, ...extra,
  };
}

const retorno = (extra: Record<string, unknown> = {}) => ({
  id: retornoId, concedidoEm: new Date('2026-12-01T12:00:00.000Z'), revogadoEm: null as Date | null, _count: { sessoes: 3 }, ...extra,
});

function sessao(id: string) {
  return {
    id, concluidaEm: new Date('2026-12-02T12:00:00.000Z'),
    ficha: { nome: 'Ficha A', prescricao: { vinculoId: 'v-0', vinculo: { alunoId: 'aluno-1' } }, exercicios: [{ exercicioId: 'e1', nome: 'Supino' }] },
    registros: [{ exercicioId: 'e1', repeticoes: 10, cargaKg: 40, duracaoSegundos: null }],
  };
}

function criarTx() {
  return {
    $queryRaw: jest.fn().mockResolvedValue([{ id: 'v-1' }]),
    compartilhamentoSessoes: { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn(), update: jest.fn() },
    retornoSessoes: { findUnique: jest.fn().mockResolvedValue(null), update: jest.fn() },
    sessaoPrescrita: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn() },
  };
}

describe('CompartilhamentoSessoesService (unitário, Prisma falso)', () => {
  let tx: ReturnType<typeof criarTx>;
  let politica: { exigirAcompanhamentoDoPersonal: jest.Mock };
  let service: CompartilhamentoSessoesService;

  beforeEach(() => {
    tx = criarTx();
    politica = { exigirAcompanhamentoDoPersonal: jest.fn().mockResolvedValue({ alunoId: 'aluno-1' }) };
    const prisma = { $transaction: jest.fn((fn: (cliente: unknown) => unknown) => fn(tx)) };
    service = new CompartilhamentoSessoesService(prisma as unknown as PrismaService, politica as unknown as VinculoAcompanhamentoPolicy);
  });

  describe('período do aluno', () => {
    it('cria a concessão com os limites UTC do fuso, fim exclusivo no dia seguinte', async () => {
      tx.compartilhamentoSessoes.create.mockImplementation(async ({ data }) => ({ ...data, revogadoEm: null }));

      await expect(service.conceder('aluno-1', 'v-1', { inicio: '2026-12-01', fim: '2026-12-05', fuso: 'America/Sao_Paulo' }))
        .resolves.toEqual({ inicio: '2026-12-01', fim: '2026-12-05', fuso: 'America/Sao_Paulo', revogadoEm: null });

      expect(tx.compartilhamentoSessoes.create).toHaveBeenCalledWith({ data: expect.objectContaining({
        vinculoId: 'v-1', inicioUtc: new Date('2026-12-01T03:00:00.000Z'), fimUtc: new Date('2026-12-06T03:00:00.000Z'),
      }) });
    });

    it('substitui uma concessão existente com novo id e reativa a revogada', async () => {
      tx.compartilhamentoSessoes.findUnique.mockResolvedValue(concessao({ revogadoEm }));
      tx.compartilhamentoSessoes.update.mockImplementation(async ({ data }) => ({ ...concessao(), ...data }));

      await expect(service.conceder('aluno-1', 'v-1', { inicio: '2026-12-31', fim: '2027-01-01', fuso: 'UTC' }))
        .resolves.toMatchObject({ inicio: '2026-12-31', fim: '2027-01-01', revogadoEm: null });
      const { data } = tx.compartilhamentoSessoes.update.mock.calls[0][0];
      expect(data.id).not.toBe(periodoId);
      expect(data.fimUtc).toEqual(new Date('2027-01-02T00:00:00.000Z'));
    });

    it('recusa dias inválidos, fim antes do início e fuso vazio ou desconhecido, sem abrir transação', async () => {
      const invalidos = [
        { inicio: '2026-02-30', fim: '2026-03-01', fuso: 'UTC' },
        { inicio: '2026-12-05', fim: '2026-12-01', fuso: 'UTC' },
        { inicio: '01/12/2026', fim: '2026-12-01', fuso: 'UTC' },
        { inicio: '2026-12-01', fim: '2026-12-01', fuso: ' ' },
        { inicio: '2026-12-01', fim: '2026-12-01', fuso: 'Marte/Olympus' },
      ];
      for (const dados of invalidos) await expect(service.conceder('aluno-1', 'v-1', dados)).rejects.toBeInstanceOf(BadRequestException);
      expect(tx.$queryRaw).not.toHaveBeenCalled();
    });

    it('consulta e revoga o período; revogar de novo ou sem concessão não escreve', async () => {
      await expect(service.consultarAluno('aluno-1', 'v-1')).resolves.toBeNull();
      tx.compartilhamentoSessoes.findUnique.mockResolvedValue(concessao());
      await expect(service.consultarAluno('aluno-1', 'v-1')).resolves.toMatchObject({ fuso: 'America/Sao_Paulo', revogadoEm: null });

      tx.compartilhamentoSessoes.update.mockResolvedValue(concessao({ revogadoEm }));
      await expect(service.revogar('aluno-1', 'v-1')).resolves.toMatchObject({ revogadoEm: revogadoEm.toISOString() });
      tx.compartilhamentoSessoes.findUnique.mockResolvedValue(concessao({ revogadoEm }));
      await service.revogar('aluno-1', 'v-1');
      tx.compartilhamentoSessoes.findUnique.mockResolvedValue(null);
      await expect(service.revogar('aluno-1', 'v-1')).resolves.toBeNull();
      expect(tx.compartilhamentoSessoes.update).toHaveBeenCalledTimes(1);
    });

    it('responde 404 quando o vínculo não é ativo do aluno', async () => {
      tx.$queryRaw.mockResolvedValue([]);
      await expect(service.consultarAluno('aluno-1', 'v-1')).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  it('consulta e revoga o retorno do aluno, uma vez só', async () => {
    await expect(service.consultarRetornoAluno('aluno-1', 'v-1')).resolves.toBeNull();
    tx.retornoSessoes.findUnique.mockResolvedValue(retorno());
    await expect(service.consultarRetornoAluno('aluno-1', 'v-1')).resolves.toEqual({
      quantidade: 3, concedidoEm: '2026-12-01T12:00:00.000Z', revogadoEm: null,
    });

    tx.retornoSessoes.update.mockResolvedValue(retorno({ revogadoEm }));
    await expect(service.revogarRetorno('aluno-1', 'v-1')).resolves.toMatchObject({ revogadoEm: revogadoEm.toISOString() });
    tx.retornoSessoes.findUnique.mockResolvedValue(retorno({ revogadoEm }));
    await service.revogarRetorno('aluno-1', 'v-1');
    tx.retornoSessoes.findUnique.mockResolvedValue(null);
    await expect(service.revogarRetorno('aluno-1', 'v-1')).resolves.toBeNull();
    expect(tx.retornoSessoes.update).toHaveBeenCalledTimes(1);
  });

  describe('listar (personal)', () => {
    it('sem fonte vigente, devolve não autorizado com o resumo e sem consultar sessões', async () => {
      tx.compartilhamentoSessoes.findUnique.mockResolvedValue(concessao({ revogadoEm }));

      await expect(service.listar('personal-1', 'v-1')).resolves.toEqual({
        autorizado: false, periodo: expect.objectContaining({ revogadoEm: revogadoEm.toISOString() }), retorno: null, sessoes: [], proximoCursor: null,
      });
      expect(politica.exigirAcompanhamentoDoPersonal).toHaveBeenCalledWith(tx, 'personal-1', 'v-1', 'consulta');
      expect(tx.sessaoPrescrita.findMany).not.toHaveBeenCalled();
    });

    it('une período e retorno, pagina e emite o cursor do escopo vigente', async () => {
      tx.compartilhamentoSessoes.findUnique.mockResolvedValue(concessao());
      tx.retornoSessoes.findUnique.mockResolvedValue(retorno());
      tx.sessaoPrescrita.findMany.mockResolvedValue(Array.from({ length: 21 }, (_, i) => sessao(`s-${i}`)));

      const pagina = await service.listar('personal-1', 'v-1');

      expect(pagina.autorizado).toBe(true);
      expect(pagina.sessoes).toHaveLength(20);
      expect(pagina.sessoes[0]).toEqual({
        id: 's-0', concluidaEm: '2026-12-02T12:00:00.000Z', nomeFicha: 'Ficha A',
        exercicios: [{ exercicioId: 'e1', nome: 'Supino' }], registros: [{ exercicioId: 'e1', repeticoes: 10, cargaKg: 40, duracaoSegundos: null }],
      });
      expect(JSON.parse(Buffer.from(pagina.proximoCursor!, 'base64url').toString())).toEqual({ escopo: `${periodoId}.${retornoId}`, sessaoId: 's-19' });
      expect(tx.sessaoPrescrita.findMany.mock.calls[0][0].where).toEqual({ concluidaEm: { not: null }, OR: [
        { concluidaEm: { gte: concessao().inicioUtc, lt: concessao().fimUtc }, ficha: { prescricao: { vinculo: { alunoId: 'aluno-1' } } } },
        { retornos: { some: { retornoId } } },
      ] });
    });

    it('continua depois do marcador do cursor, aceitando o formato anterior à #96', async () => {
      tx.compartilhamentoSessoes.findUnique.mockResolvedValue(concessao());
      const marcador = { id: sessaoId, concluidaEm: new Date('2026-12-02T12:00:00.000Z') };
      tx.sessaoPrescrita.findFirst.mockResolvedValue(marcador);

      await expect(service.listar('personal-1', 'v-1', cursor({ concessaoId: periodoId, sessaoId }))).resolves.toMatchObject({ proximoCursor: null });

      const { where } = tx.sessaoPrescrita.findMany.mock.calls[0][0];
      expect(where.AND[1]).toEqual({ OR: [
        { concluidaEm: { gt: marcador.concluidaEm } }, { concluidaEm: marcador.concluidaEm, id: { gt: sessaoId } },
      ] });
    });

    it('recusa cursor de outro escopo, inválido ou de sessão fora das fontes', async () => {
      tx.retornoSessoes.findUnique.mockResolvedValue(retorno());
      await expect(service.listar('personal-1', 'v-1', cursor({ escopo: `${periodoId}.-`, sessaoId }))).rejects.toThrow('fora do escopo');
      await expect(service.listar('personal-1', 'v-1', cursor({ escopo: 'x', sessaoId }))).rejects.toThrow('Cursor inválido');
      await expect(service.listar('personal-1', 'v-1', 'y'.repeat(513))).rejects.toThrow('Cursor inválido');
      tx.sessaoPrescrita.findFirst.mockResolvedValue(null);
      await expect(service.listar('personal-1', 'v-1', cursor({ escopo: `-.${retornoId}`, sessaoId }))).rejects.toThrow('fora do escopo');
    });
  });
});
