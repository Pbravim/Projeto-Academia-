import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import type { PrismaService } from '../prisma/prisma.service';
import type { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { CorrigirAvaliacaoDto, SalvarAvaliacaoDto } from './avaliacoes.dto';
import { AvaliacoesService } from './avaliacoes.service';
import { composicaoNormalizada, gorduraDaAvaliacao, idadeNaData } from './composicao-avaliacao';

const SETE = { peito: 12, axilar_media: 14, triceps: 10, subescapular: 16, abdomen: 20, supra_iliaca: 15, coxa: 18 };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/s2cAAAAASUVORK5CYII=', 'base64');

describe('% de gordura da avaliação', () => {
  it('idade em anos completos na data da avaliação', () => {
    expect(idadeNaData('1990-05-17', '2026-05-16')).toBe(35);
    expect(idadeNaData('1990-05-17', '2026-05-17')).toBe(36);
    expect(idadeNaData('2030-01-01', '2026-05-17')).toBeNull();
    expect(idadeNaData('1800-01-01', '2026-05-17')).toBeNull();
    expect(idadeNaData('17/05/1990', '2026-05-17')).toBeNull();
  });

  it('sete dobras: Jackson e Pollock de 7 dobras e Siri, com uma casa', () => {
    // S = 105 mm, homem de 36 anos: densidade = 1,112 − 0,00043499·105 + 0,00000055·105² − 0,00028826·36.
    const densidade = 1.112 - 0.00043499 * 105 + 0.00000055 * 105 * 105 - 0.00028826 * 36;
    expect(gorduraDaAvaliacao({ dobrasMm: SETE, sexo: 'masculino', nascimento: '1990-05-17' }, '2026-12-01'))
      .toEqual({ percentual: Math.round((495 / densidade - 450) * 10) / 10, protocolo: 'jp7' });
    expect(gorduraDaAvaliacao({ dobrasMm: SETE, sexo: 'masculino', nascimento: '1990-05-17' }, '2026-12-01')?.percentual).toBe(16.1);
  });

  it('faltando alguma das sete, usa as três do sexo', () => {
    const mulher = gorduraDaAvaliacao({ dobrasMm: { triceps: 18, supra_iliaca: 16, coxa: 25 }, sexo: 'feminino', nascimento: '1996-03-10' }, '2026-12-01');
    const densidade = 1.0994921 - 0.0009929 * 59 + 0.0000023 * 59 * 59 - 0.0001392 * 30;
    expect(mulher).toEqual({ percentual: Math.round((495 / densidade - 450) * 10) / 10, protocolo: 'jp3' });
    // As três do homem são outras: com as da mulher não há conta.
    expect(gorduraDaAvaliacao({ dobrasMm: { triceps: 18, supra_iliaca: 16, coxa: 25 }, sexo: 'masculino', nascimento: '1996-03-10' }, '2026-12-01')).toBeNull();
    expect(gorduraDaAvaliacao({ dobrasMm: { peito: 10, abdomen: 20, coxa: 15 }, sexo: 'masculino', nascimento: '1996-03-10' }, '2026-12-01')?.protocolo).toBe('jp3');
  });

  it('sem sexo, sem nascimento, sem dobras ou com resultado implausível não há percentual', () => {
    expect(gorduraDaAvaliacao({ dobrasMm: SETE, nascimento: '1990-05-17' }, '2026-12-01')).toBeNull();
    expect(gorduraDaAvaliacao({ dobrasMm: SETE, sexo: 'masculino' }, '2026-12-01')).toBeNull();
    expect(gorduraDaAvaliacao({ sexo: 'masculino', nascimento: '1990-05-17' }, '2026-12-01')).toBeNull();
    expect(gorduraDaAvaliacao(null, '2026-12-01')).toBeNull();
    expect(gorduraDaAvaliacao({ dobrasMm: { peito: 0.1, abdomen: 0.1, coxa: 0.1 }, sexo: 'masculino', nascimento: '2010-05-17' }, '2026-12-01')).toBeNull();
  });

  it('normaliza: só chaves conhecidas, em ordem fixa; vazio vira nulo', () => {
    expect(composicaoNormalizada({ dobrasMm: { coxa: 18, peito: 12, intruso: 9 } as never, sexo: 'feminino', extra: 1 } as never))
      .toEqual({ dobrasMm: { peito: 12, coxa: 18 }, sexo: 'feminino' });
    expect(Object.keys(composicaoNormalizada({ dobrasMm: { coxa: 18, peito: 12 } })!.dobrasMm!)).toEqual(['peito', 'coxa']);
    expect(composicaoNormalizada({ dobrasMm: {} })).toBeNull();
    expect(composicaoNormalizada(undefined)).toBeNull();
  });
});

describe('validação da composição', () => {
  const erros = async (classe: new () => object, corpo: object) =>
    validate(plainToInstance(classe, corpo), { whitelist: true, forbidNonWhitelisted: true });
  const base = { data: '2026-12-01' };

  it('aceita dobras, sexo e nascimento; e a avaliação sem composição', async () => {
    await expect(erros(SalvarAvaliacaoDto, base)).resolves.toHaveLength(0);
    await expect(erros(SalvarAvaliacaoDto, { ...base, composicao: { dobrasMm: SETE, sexo: 'masculino', nascimento: '1990-05-17' } })).resolves.toHaveLength(0);
    await expect(erros(CorrigirAvaliacaoDto, { revisaoBase: 1, tentativaId: '3d7a1b0e-6f1c-4c1e-9a55-0f8f5e2a9d11', composicao: { dobrasMm: { coxa: 20 } } })).resolves.toHaveLength(0);
  });

  it.each([
    ['dobra negativa', { dobrasMm: { coxa: -1 } }],
    ['dobra zero', { dobrasMm: { coxa: 0 } }],
    ['dobra acima do limite', { dobrasMm: { coxa: 151 } }],
    ['dobra que não é número', { dobrasMm: { coxa: '20' } }],
    ['dobra desconhecida', { dobrasMm: { joelho: 10 } }],
    ['dobras que não são objeto', { dobrasMm: [10] }],
    ['sexo desconhecido', { sexo: 'outro' }],
    ['nascimento fora do formato', { nascimento: '17/05/1990' }],
    ['nascimento que não existe', { nascimento: '1990-02-31' }],
    ['campo desconhecido', { altura: 1 }],
  ])('recusa %s', async (_caso, composicao) => {
    expect((await erros(SalvarAvaliacaoDto, { ...base, composicao })).length).toBeGreaterThan(0);
  });

  it('recusa composição que não é objeto', async () => {
    expect((await erros(SalvarAvaliacaoDto, { ...base, composicao: 'x' })).length).toBeGreaterThan(0);
  });
});

function linha(extra: Record<string, unknown> = {}) {
  return {
    id: 'av-1', vinculoId: 'v-1', data: new Date('2026-12-01T00:00:00.000Z'), objetivos: null, experiencia: null,
    limitacoes: null, observacoes: null, pesoKg: 70, alturaCm: null, circunferencias: [], testes: [],
    composicao: null as unknown, gordura: null as unknown, publicadaEm: null as Date | null, revisaoAtual: 1, ...extra,
  };
}

function criarTx() {
  return {
    avaliacao: {
      findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(),
      createMany: jest.fn().mockResolvedValue({ count: 1 }), updateMany: jest.fn(), update: jest.fn(),
    },
    fotoAvaliacao: {
      findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn(), createMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'f-1' }), updateMany: jest.fn(),
    },
    parteFotoAvaliacao: { create: jest.fn(), createMany: jest.fn(), findUnique: jest.fn() },
    revisaoAvaliacao: { findUnique: jest.fn().mockResolvedValue(null), findFirst: jest.fn(), findMany: jest.fn().mockResolvedValue([]), create: jest.fn() },
    vinculoAcompanhamento: { findUnique: jest.fn(), findFirst: jest.fn() },
    $queryRaw: jest.fn(),
    $executeRaw: jest.fn(),
  };
}

describe('AvaliacoesService: composição e pose', () => {
  let tx: ReturnType<typeof criarTx>;
  let service: AvaliacoesService;
  const composicao = { dobrasMm: SETE, sexo: 'masculino' as const, nascimento: '1990-05-17' };
  const gordura = gorduraDaAvaliacao(composicao, '2026-12-01');

  beforeEach(() => {
    tx = criarTx();
    const politica = { exigirAcompanhamentoDoPersonal: jest.fn().mockResolvedValue({ alunoId: 'aluno-1' }) };
    const prisma = { ...tx, $transaction: jest.fn((fn: (cliente: unknown) => unknown) => fn(tx)) };
    service = new AvaliacoesService(prisma as unknown as PrismaService, politica as unknown as VinculoAcompanhamentoPolicy);
  });

  it('salvar grava a composição e o percentual calculado na data da avaliação, e devolve os dois', async () => {
    tx.avaliacao.findUnique.mockResolvedValue(linha({ composicao, gordura }));
    const salva = await service.salvar('p-1', 'v-1', 'av-1', { data: '2026-12-01', composicao });
    expect(tx.avaliacao.createMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ composicao, gordura }) }));
    expect(gordura).toEqual({ percentual: expect.any(Number), protocolo: 'jp7' });
    expect(salva).toMatchObject({ composicao, gordura });
  });

  it('salvar sem o campo composição não mexe na que está gravada (app que não conhece o campo)', async () => {
    tx.avaliacao.createMany.mockResolvedValue({ count: 0 });
    tx.avaliacao.findUnique.mockResolvedValue(linha({ composicao, gordura }));
    const salva = await service.salvar('p-1', 'v-1', 'av-1', { data: '2026-12-01' });
    for (const chamada of [tx.avaliacao.createMany, tx.avaliacao.updateMany]) {
      const { data } = chamada.mock.calls[0][0];
      expect(data).not.toHaveProperty('composicao');
      expect(data).not.toHaveProperty('gordura');
    }
    expect(salva).toMatchObject({ composicao, gordura });
  });

  it('salvar com composição vazia apaga as duas colunas, também ao regravar o rascunho', async () => {
    tx.avaliacao.createMany.mockResolvedValue({ count: 0 });
    tx.avaliacao.findUnique.mockResolvedValue(linha());
    const salva = await service.salvar('p-1', 'v-1', 'av-1', { data: '2026-12-01', composicao: {} });
    expect(tx.avaliacao.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ composicao: Prisma.DbNull, gordura: Prisma.DbNull }),
    }));
    expect(salva).not.toHaveProperty('composicao');
    expect(salva).not.toHaveProperty('gordura');
  });

  it.each([
    ['no futuro', '2999-01-01'], ['depois da data da avaliação', '2026-12-02'], ['há mais de 120 anos', '1900-01-01'],
  ])('nascimento %s é recusado sem gravar', async (_caso, nascimento) => {
    await expect(service.salvar('p-1', 'v-1', 'av-1', { data: '2026-12-01', composicao: { nascimento } })).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.avaliacao.createMany).not.toHaveBeenCalled();
  });

  it('dobras sem sexo ficam gravadas, sem percentual', async () => {
    tx.avaliacao.findUnique.mockResolvedValue(linha({ composicao: { dobrasMm: { coxa: 20 } } }));
    const salva = await service.salvar('p-1', 'v-1', 'av-1', { data: '2026-12-01', composicao: { dobrasMm: { coxa: 20 } } });
    expect(tx.avaliacao.createMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ composicao: { dobrasMm: { coxa: 20 } }, gordura: Prisma.DbNull }),
    }));
    expect(salva.composicao).toEqual({ dobrasMm: { coxa: 20 } });
    expect(salva).not.toHaveProperty('gordura');
  });

  it('corrigir guarda a composição anterior na revisão e recalcula o percentual com a nova', async () => {
    const publicadaEm = new Date('2026-12-02T10:00:00.000Z');
    const antiga = { dobrasMm: { peito: 10, abdomen: 20, coxa: 15 }, sexo: 'masculino' as const, nascimento: '1990-05-17' };
    const gorduraAntiga = gorduraDaAvaliacao(antiga, '2026-12-01');
    tx.$queryRaw.mockResolvedValue([{ id: 'av-1' }]);
    tx.avaliacao.findUniqueOrThrow.mockResolvedValue(linha({ publicadaEm, composicao: antiga, gordura: gorduraAntiga }));
    tx.avaliacao.findUnique.mockResolvedValue(linha({ publicadaEm, composicao, gordura, revisaoAtual: 2 }));

    const corrigida = await service.corrigir('p-1', 'v-1', 'av-1', { revisaoBase: 1, tentativaId: 't-1', pesoKg: 70, composicao });
    expect(tx.revisaoAvaliacao.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      composicao: antiga, gordura: gorduraAntiga, impressao: expect.objectContaining({ composicao }),
    }) });
    expect(tx.avaliacao.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ composicao, gordura, revisaoAtual: 2 }) }));
    expect(corrigida).toMatchObject({ composicao, gordura, revisao: 2 });
  });

  it('corrigir sem o campo composição a mantém, e a impressão não ganha a chave (tentativas antigas continuam reconhecidas)', async () => {
    const publicadaEm = new Date('2026-12-02T10:00:00.000Z');
    tx.$queryRaw.mockResolvedValue([{ id: 'av-1' }]);
    tx.avaliacao.findUniqueOrThrow.mockResolvedValue(linha({ publicadaEm, composicao, gordura }));
    tx.avaliacao.findUnique.mockResolvedValue(linha({ publicadaEm, composicao, gordura, revisaoAtual: 2 }));
    const corrigida = await service.corrigir('p-1', 'v-1', 'av-1', { revisaoBase: 1, tentativaId: 't-1', pesoKg: 71 });
    const { impressao } = tx.revisaoAvaliacao.create.mock.calls[0][0].data;
    expect(impressao).not.toHaveProperty('composicao');
    const { data } = tx.avaliacao.update.mock.calls[0][0];
    expect(data).not.toHaveProperty('composicao');
    expect(data).not.toHaveProperty('gordura');
    expect(corrigida).toMatchObject({ composicao, gordura });
  });

  it('corrigir com composição vazia a apaga, e isso é outra tentativa que não a de quem não mandou o campo', async () => {
    const publicadaEm = new Date('2026-12-02T10:00:00.000Z');
    tx.$queryRaw.mockResolvedValue([{ id: 'av-1' }]);
    tx.avaliacao.findUniqueOrThrow.mockResolvedValue(linha({ publicadaEm, composicao, gordura }));
    tx.avaliacao.findUnique.mockResolvedValue(linha({ publicadaEm, revisaoAtual: 2 }));
    await service.corrigir('p-1', 'v-1', 'av-1', { revisaoBase: 1, tentativaId: 't-1', pesoKg: 70, composicao: {} });
    expect(tx.avaliacao.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ composicao: Prisma.DbNull, gordura: Prisma.DbNull }),
    }));
    const { impressao } = tx.revisaoAvaliacao.create.mock.calls[0][0].data;
    expect(impressao).toHaveProperty('composicao', null);

    // A mesma tentativa repetida sem o campo é outro pedido.
    tx.revisaoAvaliacao.findUnique.mockResolvedValue({ impressao, revisaoResultante: 2 });
    await expect(service.corrigir('p-1', 'v-1', 'av-1', { revisaoBase: 1, tentativaId: 't-1', pesoKg: 70 })).rejects.toBeInstanceOf(ConflictException);
  });

  it('repetir a tentativa com a mesma composição em outra ordem devolve a revisão dela; com outra composição, recusa', async () => {
    const publicadaEm = new Date('2026-12-02T10:00:00.000Z');
    const antiga = { dobrasMm: { peito: 10, abdomen: 20, coxa: 15 }, sexo: 'masculino' as const, nascimento: '1990-05-17' };
    const gorduraAntiga = gorduraDaAvaliacao(antiga, '2026-12-01');
    tx.$queryRaw.mockResolvedValue([{ id: 'av-1' }]);
    // A avaliação já está na revisão 3, com outra composição: a repetição da tentativa da revisão 2 devolve a da revisão 2.
    const viva = linha({ publicadaEm, revisaoAtual: 3, composicao: { dobrasMm: { coxa: 30 } }, gordura: null });
    tx.avaliacao.findUniqueOrThrow.mockResolvedValue({ ...viva, fotos: [] });
    const impressao = {
      revisaoBase: 1, objetivos: null, experiencia: null, limitacoes: null, observacoes: null, pesoKg: 70, alturaCm: null,
      circunferencias: [], testes: [], composicao: antiga,
    };
    tx.revisaoAvaliacao.findUnique.mockResolvedValue({ impressao, revisaoResultante: 2 });
    tx.revisaoAvaliacao.findFirst.mockResolvedValue({ ...linha({ composicao: antiga, gordura: gorduraAntiga }), revisao: 2, fotosIds: [], avaliacao: viva });

    const emOutraOrdem = { nascimento: '1990-05-17', sexo: 'masculino' as const, dobrasMm: { coxa: 15, abdomen: 20, peito: 10 } };
    const repetida = await service.corrigir('p-1', 'v-1', 'av-1', { revisaoBase: 1, tentativaId: 't-1', pesoKg: 70, composicao: emOutraOrdem });
    expect(repetida).toMatchObject({ revisao: 2, composicao: antiga, gordura: gorduraAntiga });
    expect(tx.avaliacao.update).not.toHaveBeenCalled();

    // Revisão antiga sem composição não herda a da avaliação viva.
    tx.revisaoAvaliacao.findFirst.mockResolvedValue({ ...linha(), revisao: 2, fotosIds: [], avaliacao: viva });
    const semComposicao = await service.corrigir('p-1', 'v-1', 'av-1', { revisaoBase: 1, tentativaId: 't-1', pesoKg: 70, composicao: emOutraOrdem });
    expect(semComposicao.composicao).toBeUndefined();

    await expect(service.corrigir('p-1', 'v-1', 'av-1', {
      revisaoBase: 1, tentativaId: 't-1', pesoKg: 70, composicao: { ...antiga, sexo: 'feminino' },
    })).rejects.toBeInstanceOf(ConflictException);
  });

  it('corrigir recusa nascimento incompatível com a data gravada da avaliação', async () => {
    tx.$queryRaw.mockResolvedValue([{ id: 'av-1' }]);
    tx.avaliacao.findUniqueOrThrow.mockResolvedValue(linha({ publicadaEm: new Date('2026-12-02T10:00:00.000Z') }));
    await expect(service.corrigir('p-1', 'v-1', 'av-1', { revisaoBase: 1, tentativaId: 't-1', composicao: { nascimento: '2026-12-02' } }))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(tx.avaliacao.update).not.toHaveBeenCalled();
    expect(tx.revisaoAvaliacao.create).not.toHaveBeenCalled();
  });

  it('o histórico devolve a composição e o percentual de cada revisão', async () => {
    const publicadaEm = new Date('2026-12-02T10:00:00.000Z');
    tx.avaliacao.findFirst.mockResolvedValue(linha({ publicadaEm, revisaoAtual: 2 }));
    tx.revisaoAvaliacao.findMany.mockResolvedValue([{ ...linha({ composicao, gordura }), revisao: 1, publicadaEm, corrigidaEm: publicadaEm, fotosIds: [] }]);
    const [revisao] = await service.historico('p-1', 'v-1', 'av-1', 'personal');
    expect(revisao).toMatchObject({ revisao: 1, composicao, gordura });
  });

  it('a foto leva a pose informada, e a listagem a devolve', async () => {
    tx.$queryRaw.mockResolvedValue([{ id: 'av-1', publicadaEm: null }]);
    await service.anexarFoto('p-1', 'v-1', 'av-1', { buffer: png, mimetype: 'image/png' }, 'costas');
    expect(tx.fotoAvaliacao.createMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ pose: 'costas' }) }));
    expect(tx.fotoAvaliacao.updateMany).not.toHaveBeenCalled();

    tx.avaliacao.findMany.mockResolvedValue([{ ...linha(), fotos: [
      { id: 'f-1', tipo: 'image/png', tamanho: 10, pose: 'costas' }, { id: 'f-2', tipo: 'image/png', tamanho: 10, pose: null },
      { id: 'f-3', tipo: 'image/png', tamanho: 10, pose: 'de-cima' },
    ] }]);
    const [avaliacao] = await service.listar('p-1', 'v-1', 'personal');
    expect(avaliacao.fotos).toEqual([
      { id: 'f-1', tipo: 'image/png', tamanho: 10, pose: 'costas' }, { id: 'f-2', tipo: 'image/png', tamanho: 10 }, { id: 'f-3', tipo: 'image/png', tamanho: 10 },
    ]);
  });

  it('a mesma foto enviada de novo com outra pose só troca a marcação; sem pose, não mexe', async () => {
    tx.$queryRaw.mockResolvedValue([{ id: 'av-1', publicadaEm: null }]);
    tx.fotoAvaliacao.createMany.mockResolvedValue({ count: 0 });
    await service.anexarFoto('p-1', 'v-1', 'av-1', { buffer: png, mimetype: 'image/png' }, 'frente');
    expect(tx.fotoAvaliacao.updateMany).toHaveBeenCalledWith({ where: { avaliacaoId: 'av-1', hash: expect.stringMatching(/^[0-9a-f]{64}$/) }, data: { pose: 'frente' } });
    tx.fotoAvaliacao.updateMany.mockClear();
    await service.anexarFoto('p-1', 'v-1', 'av-1', { buffer: png, mimetype: 'image/png' });
    expect(tx.fotoAvaliacao.updateMany).not.toHaveBeenCalled();
  });

  it.each([['desconhecida', 'de-cima'], ['que não é texto', Object.create(null)], ['em lista', ['frente']], ['numérica', 1]])(
    'pose %s é recusada antes de qualquer gravação', async (_caso, pose) => {
      await expect(service.anexarFoto('p-1', 'v-1', 'av-1', { buffer: png, mimetype: 'image/png' }, pose)).rejects.toBeInstanceOf(BadRequestException);
      expect(tx.fotoAvaliacao.createMany).not.toHaveBeenCalled();
    });

  it('pose vazia é o mesmo que não mandar', async () => {
    tx.$queryRaw.mockResolvedValue([{ id: 'av-1', publicadaEm: null }]);
    await service.anexarFoto('p-1', 'v-1', 'av-1', { buffer: png, mimetype: 'image/png' }, '');
    expect(tx.fotoAvaliacao.createMany.mock.calls[0][0].data).not.toHaveProperty('pose');
  });

  it('foto com pose nova numa avaliação já publicada é recusada, sem trocar a marcação', async () => {
    tx.$queryRaw.mockResolvedValue([{ id: 'av-1', publicadaEm: new Date('2026-12-02T10:00:00.000Z') }]);
    await expect(service.anexarFoto('p-1', 'v-1', 'av-1', { buffer: png, mimetype: 'image/png' }, 'frente')).rejects.toBeInstanceOf(ConflictException);
    expect(tx.fotoAvaliacao.updateMany).not.toHaveBeenCalled();
  });
});
