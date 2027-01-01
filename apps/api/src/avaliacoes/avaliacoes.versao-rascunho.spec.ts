import { ConflictException } from '@nestjs/common';

import type { PrismaService } from '../prisma/prisma.service';
import type { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { AvaliacoesService, MENSAGEM_RASCUNHO_MUDOU } from './avaliacoes.service';

const publicadaEm = new Date('2026-12-02T10:00:00.000Z');
const linha = (extra: Record<string, unknown> = {}) => ({
  id: 'av-1', vinculoId: 'v-1', data: new Date('2026-12-01T00:00:00.000Z'), objetivos: null, experiencia: null,
  limitacoes: null, observacoes: null, pesoKg: 70, alturaCm: null, circunferencias: [], testes: [],
  publicadaEm: null as Date | null, revisaoAtual: 1, versaoRascunho: 3, ...extra,
});
const dados = { data: '2026-12-01', pesoKg: 71 };

function montar() {
  const tx = {
    avaliacao: { findUnique: jest.fn().mockResolvedValue(linha()), createMany: jest.fn().mockResolvedValue({ count: 0 }), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    fotoAvaliacao: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const prisma = { ...tx, $transaction: jest.fn((fn: (cliente: unknown) => unknown) => fn(tx)) };
  const politica = { exigirAcompanhamentoDoPersonal: jest.fn().mockResolvedValue({ alunoId: 'aluno-1' }) };
  return { tx, service: new AvaliacoesService(prisma as unknown as PrismaService, politica as unknown as VinculoAcompanhamentoPolicy) };
}

describe('Avaliação: versão do rascunho', () => {
  it('o rascunho devolve a versão gravada; a avaliação publicada não', async () => {
    const { tx, service } = montar();
    await expect(service.salvar('p-1', 'v-1', 'av-1', dados)).resolves.toMatchObject({ versaoDoRascunho: 3 });
    tx.avaliacao.findUnique.mockResolvedValue(linha({ publicadaEm }));
    expect(await service.publicar('p-1', 'v-1', 'av-1')).not.toHaveProperty('versaoDoRascunho');
  });

  it('cada gravação sobe a versão, e a versão informada no pedido não vai para os campos gravados', async () => {
    const { tx, service } = montar();
    await service.salvar('p-1', 'v-1', 'av-1', { ...dados, versaoDoRascunho: 3 });
    const { where, data } = tx.avaliacao.updateMany.mock.calls[0][0];
    expect(where).toEqual({ id: 'av-1', vinculoId: 'v-1', publicadaEm: null, versaoRascunho: 3 });
    expect(data.versaoRascunho).toEqual({ increment: 1 });
    expect(data).not.toHaveProperty('versaoDoRascunho');
    expect(tx.avaliacao.createMany.mock.calls[0][0].data).not.toHaveProperty('versaoDoRascunho');
  });

  it('quem não informa a versão grava como sempre (aplicativo anterior)', async () => {
    const { tx, service } = montar();
    tx.avaliacao.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.salvar('p-1', 'v-1', 'av-1', dados)).resolves.toMatchObject({ id: 'av-1' });
    expect(tx.avaliacao.updateMany.mock.calls[0][0].where).toEqual({ id: 'av-1', vinculoId: 'v-1', publicadaEm: null });
  });

  it('salvar a partir de uma versão que já mudou responde 409 em vez de gravar por cima', async () => {
    const { tx, service } = montar();
    tx.avaliacao.updateMany.mockResolvedValue({ count: 0 });
    const erro = await service.salvar('p-1', 'v-1', 'av-1', { ...dados, versaoDoRascunho: 2 }).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ConflictException);
    expect((erro as ConflictException).message).toBe(MENSAGEM_RASCUNHO_MUDOU);
  });

  it('a primeira gravação cria o rascunho mesmo com versão informada', async () => {
    const { tx, service } = montar();
    tx.avaliacao.createMany.mockResolvedValue({ count: 1 });
    await expect(service.salvar('p-1', 'v-1', 'av-1', { ...dados, versaoDoRascunho: 1 })).resolves.toMatchObject({ id: 'av-1' });
    expect(tx.avaliacao.updateMany).not.toHaveBeenCalled();
  });

  it('publicar com a versão vista só publica esse rascunho; se mudou, 409 e nada é publicado', async () => {
    const { tx, service } = montar();
    tx.avaliacao.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.publicar('p-1', 'v-1', 'av-1', 2)).rejects.toThrow(MENSAGEM_RASCUNHO_MUDOU);
    expect(tx.avaliacao.updateMany.mock.calls[0][0].where).toEqual({ id: 'av-1', vinculoId: 'v-1', publicadaEm: null, versaoRascunho: 2 });
  });

  it('publicar de novo uma avaliação já publicada continua respondendo com ela, com ou sem versão', async () => {
    const { tx, service } = montar();
    tx.avaliacao.updateMany.mockResolvedValue({ count: 0 });
    tx.avaliacao.findUnique.mockResolvedValue(linha({ publicadaEm }));
    await expect(service.publicar('p-1', 'v-1', 'av-1', 3)).resolves.toMatchObject({ publicadaEm: publicadaEm.toISOString() });
  });
});
