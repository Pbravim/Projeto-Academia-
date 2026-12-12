import { createHash } from 'node:crypto';

import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';

import type { PrismaService } from '../prisma/prisma.service';
import type { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { AvaliacoesService, LIMITE_FOTO_AVALIACAO, projetarRevisaoPublicada } from './avaliacoes.service';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/s2cAAAAASUVORK5CYII=', 'base64');
const publicadaEm = new Date('2026-12-02T10:00:00.000Z');
const corrigidaEm = new Date('2026-12-03T10:00:00.000Z');

function linha(extra: Record<string, unknown> = {}) {
  return {
    id: 'av-1', vinculoId: 'v-1', data: new Date('2026-12-01T00:00:00.000Z'), objetivos: 'Ganhar força', experiencia: null,
    limitacoes: null, observacoes: null, pesoKg: 70, alturaCm: null, circunferencias: [{ nome: 'Cintura', valorCm: 80 }],
    testes: [], publicadaEm: null as Date | null, revisaoAtual: 1, ...extra,
  };
}

const fotoPng = { id: 'f-1', tipo: 'image/png', tamanho: png.length };

/** Cliente transacional falso: cada método é um jest.fn configurável por teste. */
function criarTx() {
  return {
    avaliacao: {
      findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(),
      createMany: jest.fn(), updateMany: jest.fn(), update: jest.fn(),
    },
    fotoAvaliacao: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn(), createMany: jest.fn(), findUniqueOrThrow: jest.fn() },
    parteFotoAvaliacao: { create: jest.fn(), findUnique: jest.fn() },
    revisaoAvaliacao: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn().mockResolvedValue([]), create: jest.fn() },
    vinculoAcompanhamento: { findUnique: jest.fn(), findFirst: jest.fn() },
    $queryRaw: jest.fn(),
    $executeRaw: jest.fn(),
  };
}

describe('AvaliacoesService (unitário, Prisma falso)', () => {
  let tx: ReturnType<typeof criarTx>;
  let politica: { exigirAcompanhamentoDoPersonal: jest.Mock };
  let service: AvaliacoesService;

  beforeEach(() => {
    tx = criarTx();
    politica = { exigirAcompanhamentoDoPersonal: jest.fn().mockResolvedValue({ alunoId: 'aluno-1' }) };
    const prisma = { ...tx, $transaction: jest.fn((fn: (cliente: unknown) => unknown) => fn(tx)) };
    service = new AvaliacoesService(prisma as unknown as PrismaService, politica as unknown as VinculoAcompanhamentoPolicy);
  });

  describe('listar', () => {
    it('como aluno, devolve só o vínculo dele e marca correção não vista pela leitura', async () => {
      tx.vinculoAcompanhamento.findUnique.mockResolvedValue({ avaliacoes: [
        { ...linha({ publicadaEm, revisaoAtual: 2 }), fotos: [fotoPng], leituras: [{ vistoRevisao: 1 }] },
        { ...linha({ id: 'av-2', publicadaEm }), fotos: [], leituras: [] },
      ] });

      const avaliacoes = await service.listar('aluno-1', 'v-1', 'aluno');

      expect(tx.vinculoAcompanhamento.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'v-1', alunoId: 'aluno-1' } }));
      expect(avaliacoes.map(({ id, correcaoNaoVista, revisao }) => ({ id, correcaoNaoVista, revisao }))).toEqual([
        { id: 'av-1', correcaoNaoVista: true, revisao: 2 },
        { id: 'av-2', correcaoNaoVista: false, revisao: 1 },
      ]);
      expect(avaliacoes[0]).toMatchObject({ data: '2026-12-01', objetivos: 'Ganhar força', experiencia: undefined, fotos: [fotoPng] });
      expect(politica.exigirAcompanhamentoDoPersonal).not.toHaveBeenCalled();
    });

    it('como aluno sem o vínculo, responde 404', async () => {
      tx.vinculoAcompanhamento.findUnique.mockResolvedValue(null);
      await expect(service.listar('aluno-1', 'v-1', 'aluno')).rejects.toBeInstanceOf(NotFoundException);
    });

    it('como personal, passa pela política de consulta e lista também os rascunhos', async () => {
      tx.avaliacao.findMany.mockResolvedValue([{ ...linha(), fotos: [fotoPng] }]);

      const avaliacoes = await service.listar('personal-1', 'v-1', 'personal');

      expect(politica.exigirAcompanhamentoDoPersonal).toHaveBeenCalledWith(tx, 'personal-1', 'v-1', 'consulta');
      expect(avaliacoes).toEqual([expect.objectContaining({ id: 'av-1', publicadaEm: null, fotos: [fotoPng] })]);
      expect(avaliacoes[0]).not.toHaveProperty('correcaoNaoVista');
    });

    it('recusa um tipo de foto desconhecido no armazenamento', async () => {
      tx.avaliacao.findMany.mockResolvedValue([{ ...linha(), fotos: [{ ...fotoPng, tipo: 'image/gif' }] }]);
      await expect(service.listar('personal-1', 'v-1', 'personal')).rejects.toThrow('Tipo de foto de avaliação inválido');
    });
  });

  describe('salvar e publicar', () => {
    const dados = { data: '2026-12-01', objetivos: 'Ganhar força', circunferencias: [{ nome: 'Cintura', valorCm: 80 }] };

    it('cria o rascunho na primeira gravação, com os campos ausentes nulos', async () => {
      tx.avaliacao.createMany.mockResolvedValue({ count: 1 });
      tx.avaliacao.findUnique.mockResolvedValue(linha());

      await expect(service.salvar('personal-1', 'v-1', 'av-1', dados)).resolves.toMatchObject({ id: 'av-1', publicadaEm: null });

      expect(politica.exigirAcompanhamentoDoPersonal).toHaveBeenCalledWith(tx, 'personal-1', 'v-1', 'atendimento');
      expect(tx.avaliacao.createMany).toHaveBeenCalledWith({
        data: expect.objectContaining({ id: 'av-1', vinculoId: 'v-1', experiencia: null, pesoKg: null, testes: [] }), skipDuplicates: true,
      });
      expect(tx.avaliacao.updateMany).not.toHaveBeenCalled();
    });

    it('atualiza só um rascunho existente e responde 409 se ele já foi publicado', async () => {
      tx.avaliacao.createMany.mockResolvedValue({ count: 0 });
      tx.avaliacao.findUnique.mockResolvedValue(linha({ publicadaEm }));

      await expect(service.salvar('personal-1', 'v-1', 'av-1', dados)).rejects.toBeInstanceOf(ConflictException);
      expect(tx.avaliacao.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'av-1', vinculoId: 'v-1', publicadaEm: null } }));
    });

    it('responde 404 quando a avaliação não existe no vínculo', async () => {
      tx.avaliacao.createMany.mockResolvedValue({ count: 0 });
      tx.avaliacao.findUnique.mockResolvedValue(null);
      await expect(service.salvar('personal-1', 'v-1', 'av-1', dados)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('publica só o rascunho e devolve a avaliação com as fotos', async () => {
      tx.avaliacao.findUnique.mockResolvedValue(linha({ publicadaEm }));
      tx.fotoAvaliacao.findMany.mockResolvedValue([fotoPng]);

      await expect(service.publicar('personal-1', 'v-1', 'av-1')).resolves.toMatchObject({
        publicadaEm: publicadaEm.toISOString(), fotos: [fotoPng],
      });
      expect(tx.avaliacao.updateMany).toHaveBeenCalledWith({
        where: { id: 'av-1', vinculoId: 'v-1', publicadaEm: null }, data: { publicadaEm: expect.any(Date) },
      });
    });
  });

  describe('corrigir', () => {
    const correcao = { revisaoBase: 1, tentativaId: 't-1', objetivos: 'Novo objetivo', testes: [{ nome: 'Prancha', resultado: 60, unidade: 's' }] };
    const impressao = {
      revisaoBase: 1, objetivos: 'Novo objetivo', experiencia: null, limitacoes: null, observacoes: null, pesoKg: null, alturaCm: null,
      circunferencias: [], testes: [{ nome: 'Prancha', resultado: 60, unidade: 's' }],
    };

    beforeEach(() => {
      tx.$queryRaw.mockResolvedValue([{ id: 'av-1' }]);
      tx.avaliacao.findUniqueOrThrow.mockResolvedValue(linha({ publicadaEm }));
      tx.revisaoAvaliacao.findUnique.mockResolvedValue(null);
    });

    it('grava o snapshot da revisão atual com as fotos e sobe a revisão', async () => {
      tx.fotoAvaliacao.findMany.mockResolvedValueOnce([{ id: 'f-1' }]).mockResolvedValue([fotoPng]);
      tx.avaliacao.findUnique.mockResolvedValue(linha({ publicadaEm, revisaoAtual: 2, objetivos: 'Novo objetivo' }));

      await expect(service.corrigir('personal-1', 'v-1', 'av-1', correcao as never)).resolves.toMatchObject({ revisao: 2, objetivos: 'Novo objetivo' });

      expect(tx.revisaoAvaliacao.create).toHaveBeenCalledWith({ data: expect.objectContaining({
        avaliacaoId: 'av-1', revisao: 1, revisaoResultante: 2, tentativaId: 't-1', objetivos: 'Ganhar força', fotosIds: ['f-1'], impressao,
      }) });
      expect(tx.avaliacao.update).toHaveBeenCalledWith({ where: { id: 'av-1' }, data: expect.objectContaining({ objetivos: 'Novo objetivo', revisaoAtual: 2 }) });
    });

    it('responde 404 sem a linha travada e 409 para um rascunho', async () => {
      tx.$queryRaw.mockResolvedValueOnce([]);
      await expect(service.corrigir('personal-1', 'v-1', 'av-1', correcao as never)).rejects.toBeInstanceOf(NotFoundException);

      tx.avaliacao.findUniqueOrThrow.mockResolvedValueOnce(linha());
      await expect(service.corrigir('personal-1', 'v-1', 'av-1', correcao as never)).rejects.toThrow('Só é possível corrigir');
    });

    it('responde 409 quando outra sessão já corrigiu a revisão base', async () => {
      tx.avaliacao.findUniqueOrThrow.mockResolvedValue(linha({ publicadaEm, revisaoAtual: 3 }));
      await expect(service.corrigir('personal-1', 'v-1', 'av-1', correcao as never)).rejects.toThrow('corrigida por outra sessão');
      expect(tx.revisaoAvaliacao.create).not.toHaveBeenCalled();
    });

    it('repete a mesma tentativa sem gravar: devolve a revisão atual quando ela é a resultante', async () => {
      tx.revisaoAvaliacao.findUnique.mockResolvedValue({ impressao: { ...impressao }, revisaoResultante: 2 });
      tx.avaliacao.findUniqueOrThrow
        .mockResolvedValueOnce(linha({ publicadaEm, revisaoAtual: 2 }))
        .mockResolvedValueOnce({ ...linha({ publicadaEm, revisaoAtual: 2 }), fotos: [fotoPng] });

      await expect(service.corrigir('personal-1', 'v-1', 'av-1', correcao as never)).resolves.toMatchObject({ revisao: 2, fotos: [fotoPng] });
      expect(tx.revisaoAvaliacao.create).not.toHaveBeenCalled();
    });

    it('repete uma tentativa antiga: monta a resposta pelo snapshot, só com as fotos dele', async () => {
      tx.revisaoAvaliacao.findUnique.mockResolvedValue({ impressao, revisaoResultante: 2 });
      tx.avaliacao.findUniqueOrThrow
        .mockResolvedValueOnce(linha({ publicadaEm, revisaoAtual: 3 }))
        .mockResolvedValueOnce({ ...linha({ publicadaEm, revisaoAtual: 3 }), fotos: [] });
      tx.revisaoAvaliacao.findFirst.mockResolvedValue({
        ...linha({ publicadaEm }), revisao: 2, objetivos: 'Revisão dois', fotosIds: ['f-1'], avaliacao: linha({ publicadaEm, revisaoAtual: 3 }),
      });
      tx.fotoAvaliacao.findMany.mockResolvedValue([fotoPng, { id: 'f-2', tipo: 'image/jpeg', tamanho: 10 }]);

      await expect(service.corrigir('personal-1', 'v-1', 'av-1', correcao as never)).resolves.toMatchObject({
        revisao: 2, objetivos: 'Revisão dois', fotos: [fotoPng],
      });
    });

    it('responde 409 quando o snapshot da tentativa sumiu ou a tentativa veio com outros dados', async () => {
      tx.revisaoAvaliacao.findUnique.mockResolvedValue({ impressao, revisaoResultante: 2 });
      tx.avaliacao.findUniqueOrThrow
        .mockResolvedValueOnce(linha({ publicadaEm, revisaoAtual: 3 }))
        .mockResolvedValueOnce({ ...linha({ publicadaEm, revisaoAtual: 3 }), fotos: [] });
      tx.revisaoAvaliacao.findFirst.mockResolvedValue(null);
      await expect(service.corrigir('personal-1', 'v-1', 'av-1', correcao as never)).rejects.toThrow('não está disponível');

      tx.revisaoAvaliacao.findUnique.mockResolvedValue({ impressao: { ...impressao, objetivos: 'outro' }, revisaoResultante: 2 });
      await expect(service.corrigir('personal-1', 'v-1', 'av-1', correcao as never)).rejects.toThrow('já foi usado com outros dados');
    });
  });

  describe('historico e marcarVista', () => {
    const snapshot = {
      ...linha({ publicadaEm }), revisao: 1, corrigidaEm, fotosIds: ['f-1', 42],
    };

    it('lista os snapshots com as fotos de cada revisão, para o personal pela política', async () => {
      tx.avaliacao.findFirst.mockResolvedValue(linha({ publicadaEm }));
      tx.revisaoAvaliacao.findMany.mockResolvedValue([snapshot, { ...snapshot, revisao: 0, fotosIds: null }]);
      tx.fotoAvaliacao.findMany.mockResolvedValue([fotoPng, { id: 'f-2', tipo: 'image/jpeg', tamanho: 10 }]);

      const historico = await service.historico('personal-1', 'v-1', 'av-1', 'personal');

      expect(politica.exigirAcompanhamentoDoPersonal).toHaveBeenCalledWith(tx, 'personal-1', 'v-1', 'consulta');
      expect(historico).toEqual([
        expect.objectContaining({ revisao: 1, corrigidaEm: corrigidaEm.toISOString(), fotos: [fotoPng], objetivos: 'Ganhar força' }),
        expect.objectContaining({ revisao: 0, fotos: [] }),
      ]);
    });

    it('para o aluno, só a avaliação publicada do próprio vínculo; sem ela, 404', async () => {
      tx.avaliacao.findFirst.mockResolvedValue(null);
      await expect(service.historico('aluno-1', 'v-1', 'av-1', 'aluno')).rejects.toBeInstanceOf(NotFoundException);
      expect(tx.avaliacao.findFirst).toHaveBeenCalledWith({ where: {
        id: 'av-1', vinculoId: 'v-1', publicadaEm: { not: null }, vinculo: { alunoId: 'aluno-1' },
      } });
      expect(politica.exigirAcompanhamentoDoPersonal).not.toHaveBeenCalled();
    });

    it('marca a revisão vista só se for a atual', async () => {
      tx.avaliacao.findFirst.mockResolvedValue({ revisaoAtual: 2 });
      await expect(service.marcarVista('aluno-1', 'v-1', 'av-1', 2)).resolves.toEqual({ revisao: 2 });
      expect(tx.$executeRaw).toHaveBeenCalledTimes(1);

      await expect(service.marcarVista('aluno-1', 'v-1', 'av-1', 1)).rejects.toBeInstanceOf(ConflictException);
      tx.avaliacao.findFirst.mockResolvedValue(null);
      await expect(service.marcarVista('aluno-1', 'v-1', 'av-1', 2)).rejects.toBeInstanceOf(NotFoundException);
      expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    });
  });

  describe('fotos', () => {
    it('grava a foto do rascunho travado, deduplicando pelo hash', async () => {
      tx.$queryRaw.mockResolvedValue([{ id: 'av-1', publicadaEm: null }]);
      tx.fotoAvaliacao.createMany.mockResolvedValue({ count: 1 });
      tx.fotoAvaliacao.findUniqueOrThrow.mockResolvedValue({ id: 'f-1' });

      await expect(service.anexarFoto('personal-1', 'v-1', 'av-1', { buffer: png, mimetype: 'IMAGE/PNG' })).resolves.toEqual({ id: 'f-1' });

      expect(politica.exigirAcompanhamentoDoPersonal).toHaveBeenCalledWith(tx, 'personal-1', 'v-1', 'atendimento');
      expect(tx.fotoAvaliacao.createMany).toHaveBeenCalledWith({
        data: { avaliacaoId: 'av-1', hash: expect.stringMatching(/^[0-9a-f]{64}$/), tipo: 'image/png', tamanho: png.length },
        skipDuplicates: true,
      });
      expect(tx.parteFotoAvaliacao.create).toHaveBeenCalledWith({ data: { fotoId: 'f-1', ordem: 0, conteudo: png }, select: { ordem: true } });
    });

    it('recusa arquivo vazio, grande demais, inválido ou com MIME divergente, antes de travar a avaliação', async () => {
      const recusas = [
        undefined,
        { buffer: Buffer.alloc(0), mimetype: 'image/png' },
        { buffer: Buffer.alloc(LIMITE_FOTO_AVALIACAO + 1), mimetype: 'image/png' },
        { buffer: Buffer.from('não é imagem'), mimetype: 'image/png' },
        { buffer: png, mimetype: 'image/jpeg' },
        { buffer: png },
      ];
      for (const arquivo of recusas) {
        await expect(service.anexarFoto('personal-1', 'v-1', 'av-1', arquivo)).rejects.toBeInstanceOf(BadRequestException);
      }
      expect(tx.$queryRaw).not.toHaveBeenCalled();
    });

    it('responde 404 sem a avaliação e 409 quando ela já foi publicada', async () => {
      tx.$queryRaw.mockResolvedValueOnce([]);
      await expect(service.anexarFoto('personal-1', 'v-1', 'av-1', { buffer: png, mimetype: 'image/png' })).rejects.toBeInstanceOf(NotFoundException);
      tx.$queryRaw.mockResolvedValueOnce([{ id: 'av-1', publicadaEm }]);
      await expect(service.anexarFoto('personal-1', 'v-1', 'av-1', { buffer: png, mimetype: 'image/png' })).rejects.toBeInstanceOf(ConflictException);
      expect(tx.fotoAvaliacao.createMany).not.toHaveBeenCalled();
    });

    it('abre a foto para o personal pela política, incluindo rascunho', async () => {
      tx.fotoAvaliacao.findFirst.mockResolvedValue({ id: 'f-1', tipo: 'image/png', tamanho: png.length, hash: createHash('sha256').update(png).digest('hex') });
      tx.parteFotoAvaliacao.findUnique.mockResolvedValue({ conteudo: png });

      await expect(service.abrirFoto('personal-1', 'v-1', 'personal', 'av-1', 'f-1')).resolves.toMatchObject({ tipo: 'image/png' });

      expect(politica.exigirAcompanhamentoDoPersonal).toHaveBeenCalledWith(tx, 'personal-1', 'v-1', 'consulta');
      expect(tx.fotoAvaliacao.findFirst).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'f-1', avaliacaoId: 'av-1', avaliacao: { vinculoId: 'v-1' } },
      }));
    });

    it('abre a foto para o aluno do vínculo só em avaliação publicada; sem vínculo ou sem foto, 404', async () => {
      tx.vinculoAcompanhamento.findFirst.mockResolvedValueOnce(null);
      await expect(service.abrirFoto('aluno-1', 'v-1', 'aluno', 'av-1', 'f-1')).rejects.toThrow('Vínculo não encontrado');

      tx.vinculoAcompanhamento.findFirst.mockResolvedValue({ id: 'v-1' });
      tx.fotoAvaliacao.findFirst.mockResolvedValueOnce(null);
      await expect(service.abrirFoto('aluno-1', 'v-1', 'aluno', 'av-1', 'f-1')).rejects.toThrow('Foto da avaliação não encontrada');
      expect(tx.fotoAvaliacao.findFirst).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'f-1', avaliacaoId: 'av-1', avaliacao: { vinculoId: 'v-1', publicadaEm: { not: null } } },
      }));
      expect(politica.exigirAcompanhamentoDoPersonal).not.toHaveBeenCalled();
    });
  });

  describe('projetarRevisaoPublicada', () => {
    it('projeta a revisão atual da linha viva e uma anterior do snapshot, sem fotos', async () => {
      tx.avaliacao.findFirst.mockResolvedValue(linha({ publicadaEm, revisaoAtual: 2 }));
      await expect(projetarRevisaoPublicada(tx as never, 'av-1', 2)).resolves.toEqual({
        id: 'av-1', revisao: 2, data: '2026-12-01', objetivos: 'Ganhar força', experiencia: undefined, limitacoes: undefined,
        observacoes: undefined, pesoKg: 70, alturaCm: undefined, circunferencias: [{ nome: 'Cintura', valorCm: 80 }], testes: [],
        publicadaEm: publicadaEm.toISOString(),
      });
      expect(tx.revisaoAvaliacao.findUnique).not.toHaveBeenCalled();

      tx.revisaoAvaliacao.findUnique.mockResolvedValue({ ...linha({ publicadaEm }), objetivos: 'Antes' });
      await expect(projetarRevisaoPublicada(tx as never, 'av-1', 1)).resolves.toMatchObject({ revisao: 1, objetivos: 'Antes' });
      expect(tx.revisaoAvaliacao.findUnique).toHaveBeenCalledWith({ where: { avaliacaoId_revisao: { avaliacaoId: 'av-1', revisao: 1 } } });
    });

    it('devolve null para avaliação não publicada ou revisão inexistente', async () => {
      tx.avaliacao.findFirst.mockResolvedValueOnce(null);
      await expect(projetarRevisaoPublicada(tx as never, 'av-1', 1)).resolves.toBeNull();
      tx.avaliacao.findFirst.mockResolvedValueOnce(linha({ publicadaEm, revisaoAtual: 2 }));
      tx.revisaoAvaliacao.findUnique.mockResolvedValueOnce(null);
      await expect(projetarRevisaoPublicada(tx as never, 'av-1', 7)).resolves.toBeNull();
    });
  });
});
