import { createHash } from 'node:crypto';

import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';

import type { PrismaService } from '../prisma/prisma.service';

import { CompartilhamentoItensService } from './compartilhamento-itens.service';
import type { VinculoAcompanhamentoPolicy } from './vinculo-acompanhamento.policy';

const avaliacaoId = '11111111-1111-4111-8111-111111111111';
const fotoId = '22222222-2222-4222-8222-222222222222';
const publicadaEm = new Date('2026-12-02T10:00:00.000Z');
const cursor = (valor: unknown) => Buffer.from(JSON.stringify(valor)).toString('base64url');

function criarTx() {
  return {
    $queryRaw: jest.fn().mockResolvedValue([{ id: 'destino' }]),
    avaliacao: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn() },
    fotoAvaliacao: { findFirst: jest.fn() },
    parteFotoAvaliacao: { findUnique: jest.fn() },
    revisaoAvaliacao: { findUnique: jest.fn() },
    compartilhamentoFoto: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), updateMany: jest.fn(), findFirst: jest.fn() },
    compartilhamentoAvaliacao: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), updateMany: jest.fn(), findFirst: jest.fn() },
  };
}

function opcao(id: string, data: string, extra: Record<string, unknown> = {}) {
  return { id, data: new Date(`${data}T00:00:00.000Z`), revisaoAtual: 1, compartilhamentos: [], fotos: [], ...extra };
}

describe('CompartilhamentoItensService (unitário, Prisma falso)', () => {
  let tx: ReturnType<typeof criarTx>;
  let politica: { exigirAcompanhamentoDoPersonal: jest.Mock };
  let service: CompartilhamentoItensService;

  beforeEach(() => {
    tx = criarTx();
    politica = { exigirAcompanhamentoDoPersonal: jest.fn().mockResolvedValue({ alunoId: 'aluno-1' }) };
    const prisma = { $transaction: jest.fn((fn: (cliente: unknown) => unknown) => fn(tx)) };
    service = new CompartilhamentoItensService(prisma as unknown as PrismaService, politica as unknown as VinculoAcompanhamentoPolicy);
  });

  describe('listarOpcoes', () => {
    it('pagina as avaliações publicadas do aluno com o estado de cada concessão e o próximo cursor', async () => {
      const linhas = Array.from({ length: 21 }, (_, i) => opcao(`00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, '2026-12-01'));
      linhas[0] = opcao(linhas[0].id, '2026-12-01', {
        revisaoAtual: 2, compartilhamentos: [{ revisao: 1 }],
        fotos: [{ id: fotoId, tipo: 'image/png', tamanho: 10, compartilhamentos: [{ id: 'c' }] }, { id: 'f2', tipo: 'image/jpeg', tamanho: 5, compartilhamentos: [] }],
      });
      tx.avaliacao.findMany.mockResolvedValue(linhas);

      const pagina = await service.listarOpcoes('aluno-1', 'destino');

      expect(pagina.itens).toHaveLength(20);
      expect(pagina.itens[0]).toEqual({
        id: linhas[0].id, data: '2026-12-01', revisaoAtual: 2, revisaoCompartilhada: 1,
        fotos: [{ id: fotoId, tipo: 'image/png', tamanho: 10, compartilhada: true }, { id: 'f2', tipo: 'image/jpeg', tamanho: 5, compartilhada: false }],
      });
      expect(pagina.itens[1].revisaoCompartilhada).toBeNull();
      expect(JSON.parse(Buffer.from(pagina.proximoCursor!, 'base64url').toString())).toEqual({ data: '2026-12-01', id: linhas[19].id });
      expect(tx.avaliacao.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { publicadaEm: { not: null }, vinculo: { alunoId: 'aluno-1' } } }));
    });

    it('com cursor, continua depois da última data e id; na última página não há cursor', async () => {
      tx.avaliacao.findMany.mockResolvedValue([opcao(avaliacaoId, '2026-11-30')]);
      const pagina = await service.listarOpcoes('aluno-1', 'destino', cursor({ data: '2026-12-01', id: fotoId }));

      expect(pagina.proximoCursor).toBeNull();
      const { where } = tx.avaliacao.findMany.mock.calls[0][0];
      expect(where.OR).toEqual([
        { data: { lt: new Date('2026-12-01T00:00:00.000Z') } },
        { data: new Date('2026-12-01T00:00:00.000Z'), id: { gt: fotoId } },
      ]);
    });

    it('recusa cursor malformado, longo demais ou com campos inválidos, sem abrir transação', async () => {
      for (const invalido of ['%%%', 'x'.repeat(513), cursor({ data: '2026-13-45', id: fotoId }), cursor({ data: '2026-12-01', id: 'x' }), cursor(null)]) {
        expect(() => service.listarOpcoes('aluno-1', 'destino', invalido)).toThrow(BadRequestException);
      }
      expect(tx.$queryRaw).not.toHaveBeenCalled();
    });

    it('responde 404 quando o destino não é um vínculo ativo do aluno', async () => {
      tx.$queryRaw.mockResolvedValue([]);
      await expect(service.listarOpcoes('aluno-1', 'destino')).rejects.toThrow('Vínculo ativo não encontrado');
    });
  });

  describe('conceder', () => {
    it('valida a revisão conforme o tipo antes da transação', () => {
      expect(() => service.conceder('aluno-1', 'destino', 'avaliacao', avaliacaoId)).toThrow(BadRequestException);
      expect(() => service.conceder('aluno-1', 'destino', 'foto', fotoId, 1)).toThrow(BadRequestException);
    });

    it('concede uma foto nova com a origem, reativa uma revogada e mantém uma vigente', async () => {
      tx.fotoAvaliacao.findFirst.mockResolvedValue({ avaliacaoId, avaliacao: { vinculoId: 'origem' } });

      tx.compartilhamentoFoto.findUnique.mockResolvedValueOnce(null);
      await expect(service.conceder('aluno-1', 'destino', 'foto', fotoId)).resolves.toEqual({ tipo: 'foto', id: fotoId, compartilhado: true, revisao: null });
      expect(tx.compartilhamentoFoto.create).toHaveBeenCalledWith({ data: expect.objectContaining({
        vinculoId: 'destino', alunoId: 'aluno-1', avaliacaoId, vinculoOrigemId: 'origem', fotoId,
      }) });

      tx.compartilhamentoFoto.findUnique.mockResolvedValueOnce({ id: 'c1', revogadoEm: publicadaEm });
      await service.conceder('aluno-1', 'destino', 'foto', fotoId);
      expect(tx.compartilhamentoFoto.update).toHaveBeenCalledWith({ where: { id: 'c1' }, data: { revogadoEm: null, concedidoEm: expect.any(Date) } });

      tx.compartilhamentoFoto.findUnique.mockResolvedValueOnce({ id: 'c1', revogadoEm: null });
      await service.conceder('aluno-1', 'destino', 'foto', fotoId);
      expect(tx.compartilhamentoFoto.create).toHaveBeenCalledTimes(1);
      expect(tx.compartilhamentoFoto.update).toHaveBeenCalledTimes(1);
    });

    it('responde 404 para foto que não é de avaliação publicada do aluno', async () => {
      tx.fotoAvaliacao.findFirst.mockResolvedValue(null);
      await expect(service.conceder('aluno-1', 'destino', 'foto', fotoId)).rejects.toBeInstanceOf(NotFoundException);
      expect(tx.compartilhamentoFoto.findUnique).not.toHaveBeenCalled();
    });

    it('concede a avaliação na revisão atual, troca a revisão de uma concessão antiga e é idempotente', async () => {
      tx.avaliacao.findFirst.mockResolvedValue({ vinculoId: 'origem', revisaoAtual: 2 });

      tx.compartilhamentoAvaliacao.findUnique.mockResolvedValueOnce(null);
      await expect(service.conceder('aluno-1', 'destino', 'avaliacao', avaliacaoId, 2)).resolves.toEqual({
        tipo: 'avaliacao', id: avaliacaoId, compartilhado: true, revisao: 2,
      });
      expect(tx.compartilhamentoAvaliacao.create).toHaveBeenCalledWith({ data: expect.objectContaining({
        vinculoId: 'destino', alunoId: 'aluno-1', vinculoOrigemId: 'origem', avaliacaoId, revisao: 2,
      }) });

      tx.compartilhamentoAvaliacao.findUnique.mockResolvedValueOnce({ id: 'c1', revogadoEm: null, revisao: 1 });
      await service.conceder('aluno-1', 'destino', 'avaliacao', avaliacaoId, 2);
      expect(tx.compartilhamentoAvaliacao.update).toHaveBeenCalledWith({
        where: { id: 'c1' }, data: { revisao: 2, revogadoEm: null, concedidoEm: expect.any(Date) },
      });

      tx.compartilhamentoAvaliacao.findUnique.mockResolvedValueOnce({ id: 'c1', revogadoEm: null, revisao: 2 });
      await service.conceder('aluno-1', 'destino', 'avaliacao', avaliacaoId, 2);
      expect(tx.compartilhamentoAvaliacao.update).toHaveBeenCalledTimes(1);
    });

    it('responde 409 quando a revisão pedida não é a atual e 404 sem a avaliação', async () => {
      tx.avaliacao.findFirst.mockResolvedValueOnce({ vinculoId: 'origem', revisaoAtual: 3 });
      await expect(service.conceder('aluno-1', 'destino', 'avaliacao', avaliacaoId, 2)).rejects.toBeInstanceOf(ConflictException);
      tx.avaliacao.findFirst.mockResolvedValueOnce(null);
      await expect(service.conceder('aluno-1', 'destino', 'avaliacao', avaliacaoId, 2)).rejects.toBeInstanceOf(NotFoundException);
      expect(tx.compartilhamentoAvaliacao.create).not.toHaveBeenCalled();
    });
  });

  it('revoga só a concessão vigente do item, depois de conferir que ele é do aluno', async () => {
    tx.fotoAvaliacao.findFirst.mockResolvedValue({ avaliacaoId, avaliacao: { vinculoId: 'origem' } });
    await expect(service.revogar('aluno-1', 'destino', 'foto', fotoId)).resolves.toEqual({ tipo: 'foto', id: fotoId, compartilhado: false, revisao: null });
    expect(tx.compartilhamentoFoto.updateMany).toHaveBeenCalledWith({
      where: { vinculoId: 'destino', fotoId, revogadoEm: null }, data: { revogadoEm: expect.any(Date) },
    });

    tx.avaliacao.findFirst.mockResolvedValue({ vinculoId: 'origem', revisaoAtual: 1 });
    await service.revogar('aluno-1', 'destino', 'avaliacao', avaliacaoId);
    expect(tx.compartilhamentoAvaliacao.updateMany).toHaveBeenCalledWith({
      where: { vinculoId: 'destino', avaliacaoId, revogadoEm: null }, data: { revogadoEm: expect.any(Date) },
    });
  });

  describe('leituras do personal', () => {
    it('lista os itens concedidos pela política de consulta, com cursor da página seguinte', async () => {
      const concedidoEm = new Date('2026-12-05T12:00:00.000Z');
      const linhas: Record<string, unknown>[] = Array.from({ length: 21 }, (_, i) => ({
        tipo: 'foto', id: `id-${i}`, concedidoEm, data: null, revisao: null, formato: 'image/jpeg', tamanho: 9,
      }));
      linhas[0] = { tipo: 'avaliacao', id: avaliacaoId, concedidoEm, data: new Date('2026-12-01T00:00:00.000Z'), revisao: 2, formato: null, tamanho: null };
      tx.$queryRaw.mockResolvedValue(linhas);

      const pagina = await service.listarCompartilhados('personal-1', 'destino');

      expect(politica.exigirAcompanhamentoDoPersonal).toHaveBeenCalledWith(tx, 'personal-1', 'destino', 'consulta');
      expect(pagina.itens).toHaveLength(20);
      expect(pagina.itens[0]).toEqual({
        tipo: 'avaliacao', id: avaliacaoId, concedidoEm: concedidoEm.toISOString(), data: '2026-12-01', revisao: 2, formato: null, tamanho: null,
      });
      expect(pagina.itens[1]).toMatchObject({ tipo: 'foto', data: null, formato: 'image/jpeg', tamanho: 9 });
      expect(JSON.parse(Buffer.from(pagina.proximoCursor!, 'base64url').toString())).toEqual({ em: concedidoEm.toISOString(), tipo: 'foto', id: 'id-19' });
    });

    it('aceita o cursor de itens e recusa um inválido', async () => {
      tx.$queryRaw.mockResolvedValue([]);
      await expect(service.listarCompartilhados('personal-1', 'destino', cursor({ em: '2026-12-05T12:00:00.000Z', tipo: 'foto', id: fotoId })))
        .resolves.toEqual({ itens: [], proximoCursor: null });
      expect(() => service.listarCompartilhados('personal-1', 'destino', cursor({ em: '2026-12-05', tipo: 'foto', id: fotoId }))).toThrow(BadRequestException);
      expect(() => service.listarCompartilhados('personal-1', 'destino', cursor({ em: '2026-12-05T12:00:00.000Z', tipo: 'video', id: fotoId }))).toThrow(BadRequestException);
    });

    it('lê a avaliação na revisão concedida e responde 404 sem concessão ou sem a revisão', async () => {
      tx.compartilhamentoAvaliacao.findFirst.mockResolvedValueOnce({ revisao: 1 });
      tx.avaliacao.findFirst.mockResolvedValueOnce({
        id: avaliacaoId, data: new Date('2026-12-01T00:00:00.000Z'), objetivos: null, experiencia: null, limitacoes: null, observacoes: null,
        pesoKg: null, alturaCm: null, circunferencias: [], testes: [], publicadaEm, revisaoAtual: 1,
      });
      await expect(service.lerAvaliacao('personal-1', 'destino', avaliacaoId)).resolves.toMatchObject({ id: avaliacaoId, revisao: 1 });
      expect(tx.compartilhamentoAvaliacao.findFirst).toHaveBeenCalledWith({
        where: { vinculoId: 'destino', alunoId: 'aluno-1', avaliacaoId, revogadoEm: null }, select: { revisao: true },
      });

      tx.compartilhamentoAvaliacao.findFirst.mockResolvedValueOnce(null);
      await expect(service.lerAvaliacao('personal-1', 'destino', avaliacaoId)).rejects.toBeInstanceOf(NotFoundException);

      tx.compartilhamentoAvaliacao.findFirst.mockResolvedValueOnce({ revisao: 1 });
      tx.avaliacao.findFirst.mockResolvedValueOnce(null);
      await expect(service.lerAvaliacao('personal-1', 'destino', avaliacaoId)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('abre só a foto concedida de avaliação publicada', async () => {
      const conteudo = Buffer.from('bytes');
      const hash = createHash('sha256').update(conteudo).digest('hex');
      tx.parteFotoAvaliacao.findUnique.mockResolvedValue({ conteudo });
      tx.compartilhamentoFoto.findFirst.mockResolvedValueOnce({ avaliacaoId });
      tx.fotoAvaliacao.findFirst.mockResolvedValueOnce({ id: fotoId, tipo: 'image/png', tamanho: 5, hash });
      await expect(service.abrirFoto('personal-1', 'destino', fotoId)).resolves.toEqual({ tipo: 'image/png', tamanho: 5, conteudo });
      expect(tx.fotoAvaliacao.findFirst).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: fotoId, avaliacaoId, avaliacao: { publicadaEm: { not: null } } },
      }));

      tx.compartilhamentoFoto.findFirst.mockResolvedValueOnce(null);
      await expect(service.abrirFoto('personal-1', 'destino', fotoId)).rejects.toBeInstanceOf(NotFoundException);

      tx.compartilhamentoFoto.findFirst.mockResolvedValueOnce({ avaliacaoId });
      tx.fotoAvaliacao.findFirst.mockResolvedValueOnce(null);
      await expect(service.abrirFoto('personal-1', 'destino', fotoId)).rejects.toBeInstanceOf(NotFoundException);

      tx.compartilhamentoFoto.findFirst.mockResolvedValueOnce({ avaliacaoId });
      tx.fotoAvaliacao.findFirst.mockResolvedValueOnce({ id: fotoId, tipo: 'image/gif', tamanho: 5, hash });
      await expect(service.abrirFoto('personal-1', 'destino', fotoId)).rejects.toThrow('Tipo de foto de avaliação inválido');
    });
  });
});
