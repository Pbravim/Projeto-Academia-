import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';

import type { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import type { PrismaService } from '../prisma/prisma.service';
import { buildValidationPipe } from '../validation';
import { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import type { Ficha, Sessao } from './prescricao-leitura';
import { PrescricoesController } from './prescricoes.controller';
import { ConcluirSessaoPrescritaDto, PublicarPrescricaoDto } from './prescricoes.dto';
import { PrescricoesService } from './prescricoes.service';
import { ResumoAcompanhamentoService } from './resumo-acompanhamento.service';
import { SessoesPrescritasService } from './sessoes-prescritas.service';

const publicadaEm = new Date('2026-01-01T05:00:00.000Z');
const ficha: Ficha = {
  numero: 1,
  prescricaoId: 'prescricao',
  nome: 'Ficha',
  publicadaEm,
  objetivo: null,
  vigenciaInicio: null,
  vigenciaFim: null,
  exercicios: [
    { prescricaoId: 'prescricao', versao: 1, exercicioId: 'agachar', nome: 'Agachamento', ordem: 0, tipo: 'reps_load',
      recomendacao: null, proprio: false, instrucoes: null, midiaUrl: null, midiaId: null },
    { prescricaoId: 'prescricao', versao: 1, exercicioId: 'prancha', nome: 'Prancha', ordem: 1, tipo: 'hold',
      recomendacao: null, proprio: false, instrucoes: null, midiaUrl: null, midiaId: null },
  ],
  prescricao: {
    id: 'prescricao',
    vinculoId: 'vinculo',
    nomeAutor: 'Personal',
    arquivada: false, estadoRev: 0, retiradaEm: null,
    vinculo: {
      id: 'vinculo', personalId: 'personal', alunoId: 'aluno', iniciadoEm: publicadaEm, encerradoEm: null,
      encerradoPorId: null, nomeAlunoAoEncerrar: null, nomePersonalAoEncerrar: null,
      aluno: { id: 'aluno', name: 'Aluno', email: 'aluno@example.test' },
    },
  },
};
const emAndamento: Sessao = {
  id: 'sessao', prescricaoId: 'prescricao', versao: 1, ficha, iniciadaEm: publicadaEm, concluidaEm: null, registros: [],
};
const registros = [
  { exercicioId: 'agachar', repeticoes: 8, cargaKg: 12.5 },
  { exercicioId: 'prancha', duracaoSegundos: 30 },
];
const concluida: Sessao = {
  ...emAndamento, concluidaEm: new Date('2026-01-01T06:00:00Z'),
  registros: [
    { ...registros[0], sessaoId: 'sessao', ordem: 0, repeticoes: 8, cargaKg: 12.5, duracaoSegundos: null },
    { ...registros[1], sessaoId: 'sessao', ordem: 1, repeticoes: null, cargaKg: null, duracaoSegundos: 30 },
  ],
};
const titular = { id: 'personal' };
const destinatario = { id: 'aluno' };
const publicacao = { id: ficha.prescricaoId, vinculoId: 'vinculo', nome: ficha.nome, exercicioIds: ['agachar', 'prancha'] };

function montar() {
  const catalogo = [
    { id: 'prancha', name: 'Prancha', trackingType: 'hold' },
    { id: 'agachar', name: 'Agachamento', trackingType: null },
  ];
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([{ id: 'vinculo', personalId: 'personal', alunoId: 'aluno' }]),
    cadastroProfissional: { findUniqueOrThrow: jest.fn().mockResolvedValue({ nome: 'Personal' }) },
    exercise: { findMany: jest.fn().mockResolvedValue(catalogo) },
    vinculoAcompanhamento: {
      findMany: jest.fn().mockResolvedValue([{ id: 'vinculo', aluno: ficha.prescricao.vinculo.aluno }]),
    },
    prescricao: {
      findUnique: jest.fn().mockResolvedValue({ vinculoId: 'vinculo', vinculo: { alunoId: 'aluno' } }),
      createMany: jest.fn().mockResolvedValue({ count: 1 }),
      findMany: jest.fn().mockResolvedValue([{ versoes: [ficha] }]),
    },
    versaoPrescricao: {
      create: jest.fn().mockResolvedValue(ficha),
      findFirst: jest.fn().mockResolvedValue(ficha),
      findFirstOrThrow: jest.fn().mockResolvedValue({ numero: 1 }),
    },
    propostaPlanoSemanal: { findFirst: jest.fn().mockResolvedValue(null) },
    sessaoPrescrita: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([emAndamento]),
      createMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: jest.fn().mockResolvedValue(emAndamento),
      update: jest.fn().mockResolvedValue(concluida),
    },
  };
  const prisma = { ...tx, $transaction: (callback: (client: typeof tx) => unknown) => callback(tx) } as unknown as PrismaService;
  const piloto = {
    podeAtender: jest.fn().mockResolvedValue(true),
    exigirAtendimento: jest.fn().mockResolvedValue(undefined),
    exigirAcesso: jest.fn().mockResolvedValue(undefined),
  };
  const pilotoService = piloto as unknown as PilotoProfissionalService;
  const vinculos = new VinculoAcompanhamentoPolicy(pilotoService);
  const prescricoes = new PrescricoesService(prisma, pilotoService, vinculos);
  const sessoes = new SessoesPrescritasService(prisma, prescricoes);
  const resumo = new ResumoAcompanhamentoService(prisma, vinculos);
  const api = new PrescricoesController(prescricoes, sessoes, resumo);
  return { api, tx, piloto };
}

describe('Prescrições', () => {
  it('resume as sessões do vínculo após verificar a permissão profissional de consulta', async () => {
    const { api, tx, piloto } = montar();
    const fim = concluida.concluidaEm?.toISOString();
    tx.propostaPlanoSemanal.findFirst.mockResolvedValueOnce({
      id: 'proposta', vinculoId: 'vinculo', nomePersonal: 'Personal', enviadaEm: publicadaEm,
      dias: [{ dia: 'seg', prescricaoId: 'prescricao' }, { dia: 'ter', prescricaoId: null }],
    });
    tx.sessaoPrescrita.findMany.mockResolvedValueOnce([concluida]);
    await expect(api.resumo(titular, 'vinculo')).resolves.toEqual({
      treinosPrevistos: 1,
      treinosRealizados: 1,
      ultimaSessao: { id: concluida.id, nomeFicha: ficha.nome, concluidaEm: fim },
      evolucao: [{
        exercicioId: 'agachar', nome: 'Agachamento',
        cargas: [{ sessaoId: concluida.id, concluidaEm: fim, cargaMaximaKg: 12.5 }],
      }],
    });
    expect(piloto.exigirAcesso).toHaveBeenCalledWith(titular.id, tx);
    expect(tx.sessaoPrescrita.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { concluidaEm: { not: null }, ficha: { prescricao: { vinculoId: 'vinculo' } } },
    }));

    tx.sessaoPrescrita.findMany.mockResolvedValueOnce([]);
    await expect(api.resumo(titular, 'vinculo')).resolves.toEqual({
      treinosPrevistos: null, treinosRealizados: 0, ultimaSessao: null, evolucao: [],
    });
    tx.$queryRaw.mockResolvedValueOnce([]);
    await expect(api.resumo(titular, 'vinculo')).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.propostaPlanoSemanal.findFirst).toHaveBeenCalledTimes(2);
  });

  it('busca no catálogo global e preserva a ordem da ficha publicada', async () => {
    const { api, tx, piloto } = montar();
    expect(await api.catalogo({ busca: '  agachamento  ' }, titular)).toEqual([
      { id: 'prancha', nome: 'Prancha', tipo: 'hold' }, { id: 'agachar', nome: 'Agachamento', tipo: 'reps_load' },
    ]);
    expect(tx.exercise.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { deletedAt: null, OR: [{ isCustom: false, userId: null }, { isCustom: true, userId: titular.id }],
        name: { contains: 'agachamento', mode: 'insensitive' } },
    }));
    expect(await api.publicar(titular, publicacao)).toMatchObject({
      autor: { nome: 'Personal' }, aluno: { nome: 'Aluno' }, exercicios: [{ id: 'agachar' }, { id: 'prancha' }],
    });
    expect(piloto.exigirAtendimento).toHaveBeenCalledWith(titular.id, tx);
    expect(tx.prescricao.createMany).toHaveBeenCalledWith({
      data: { id: publicacao.id, vinculoId: publicacao.vinculoId, nomeAutor: 'Personal' }, skipDuplicates: true,
    });
    expect(tx.versaoPrescricao.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ exercicios: { create: [
        { exercicioId: 'agachar', ordem: 0, nome: 'Agachamento', tipo: 'reps_load' },
        { exercicioId: 'prancha', ordem: 1, nome: 'Prancha', tipo: 'hold' },
      ] } }),
    }));
  });

  it('aceita repetição da publicação e rejeita mudança, catálogo não autorizado ou vínculo ausente', async () => {
    const { api, tx } = montar();
    tx.prescricao.createMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 0 });
    await expect(api.publicar(titular, publicacao)).resolves.toMatchObject({ id: publicacao.id });
    await expect(api.publicar(titular, { ...publicacao, exercicioIds: ['prancha', 'agachar'] })).rejects.toBeInstanceOf(ConflictException);
    await expect(api.publicar(titular, { ...publicacao, exercicioIds: ['outro'] })).rejects.toBeInstanceOf(BadRequestException);
    tx.$queryRaw.mockResolvedValueOnce([]);
    await expect(api.publicar(titular, publicacao)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('distingue a consulta de dados recebidos da consulta profissional', async () => {
    const { api, tx, piloto } = montar();
    expect(await api.vinculos(titular)).toEqual([{ id: 'vinculo', aluno: { id: 'aluno', nome: 'Aluno' }, emailAluno: 'aluno@example.test' }]);
    piloto.podeAtender.mockResolvedValueOnce(false);
    expect(await api.vinculos(titular)).toEqual([]);
    expect(await api.recebidas(destinatario)).toEqual([expect.objectContaining({ id: ficha.prescricaoId })]);
    expect(tx.prescricao.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { vinculo: { alunoId: 'aluno' } } }));
    expect(await api.doVinculo(titular, 'vinculo')).toHaveLength(1);
    expect(piloto.exigirAcesso).toHaveBeenCalledWith('personal', tx);
    tx.$queryRaw.mockResolvedValueOnce([]);
    await expect(api.doVinculo(titular, 'vinculo')).rejects.toBeInstanceOf(NotFoundException);
    expect(await api.consultar(titular, ficha.prescricaoId)).toMatchObject({ versao: 1 });
    expect(tx.prescricao.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: ficha.prescricaoId, vinculo: { OR: [{ alunoId: 'personal' }, { personalId: 'personal' }] } },
    }));
    piloto.exigirAcesso.mockRejectedValueOnce(new ForbiddenException());
    await expect(api.consultar(titular, ficha.prescricaoId)).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.versaoPrescricao.findFirst).toHaveBeenCalledTimes(1);
    piloto.exigirAcesso.mockRejectedValueOnce(new Error('Falha de acesso ao banco'));
    await expect(api.consultar(titular, ficha.prescricaoId)).rejects.toThrow('Falha de acesso ao banco');
    tx.versaoPrescricao.findFirst.mockResolvedValueOnce(null);
    await expect(api.consultar(destinatario, ficha.prescricaoId)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('inicia por identidade, devolve o snapshot e impede sessões duplicadas', async () => {
    const { api, tx } = montar();
    const iniciar = (id = 'sessao') => api.iniciar(destinatario, ficha.prescricaoId, { id });
    await expect(iniciar()).resolves.toMatchObject({ id: 'sessao', ficha: { versao: 1 }, concluidaEm: null });
    expect(tx.sessaoPrescrita.createMany).toHaveBeenCalledWith({ data: { id: 'sessao', prescricaoId: 'prescricao', versao: 1 }, skipDuplicates: true });
    tx.sessaoPrescrita.findFirst.mockResolvedValueOnce(emAndamento).mockResolvedValueOnce(emAndamento);
    await expect(iniciar()).resolves.toMatchObject({ id: 'sessao' });
    await expect(iniciar('outro')).rejects.toBeInstanceOf(ConflictException);
    tx.sessaoPrescrita.createMany.mockResolvedValueOnce({ count: 0 });
    await expect(iniciar()).rejects.toBeInstanceOf(ConflictException);
    tx.$queryRaw.mockResolvedValueOnce([]);
    await expect(iniciar()).rejects.toBeInstanceOf(NotFoundException);
  });

  it('registra os valores uma vez e verifica o conteúdo de uma repetição', async () => {
    const { api, tx } = montar();
    const concluir = () => api.concluir(destinatario, 'sessao', { registros });
    await expect(concluir()).resolves.toMatchObject({ id: 'sessao', concluidaEm: concluida.concluidaEm?.toISOString(), registros });
    tx.sessaoPrescrita.findUniqueOrThrow.mockResolvedValueOnce(concluida);
    await expect(concluir()).resolves.toMatchObject({ registros });
    expect(tx.sessaoPrescrita.update).toHaveBeenCalledTimes(1);
    tx.sessaoPrescrita.findUniqueOrThrow.mockResolvedValueOnce(concluida);
    await expect(api.concluir(destinatario, 'sessao', { registros: [...registros].reverse() })).rejects.toBeInstanceOf(ConflictException);
    await expect(api.concluir(destinatario, 'sessao', {
      registros: [{ exercicioId: 'prancha', repeticoes: 30 }],
    })).rejects.toBeInstanceOf(BadRequestException);
    tx.$queryRaw.mockResolvedValueOnce([]);
    await expect(concluir()).rejects.toBeInstanceOf(NotFoundException);
    tx.sessaoPrescrita.findMany.mockResolvedValueOnce([emAndamento, concluida]);
    await expect(api.historico(destinatario, ficha.prescricaoId)).resolves.toHaveLength(2);
    tx.prescricao.findUnique.mockResolvedValueOnce(null);
    await expect(api.historico(destinatario, ficha.prescricaoId)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('sincroniza com a versão e os horários locais e devolve o resultado de um reenvio', async () => {
    const { api, tx } = montar();
    const dados = {
      id: 'sessao', versao: 1, iniciadaEm: publicadaEm.toISOString(),
      concluidaEm: '2026-01-01T06:00:00.000Z', registros,
    };
    tx.$queryRaw.mockResolvedValueOnce([{ id: ficha.prescricaoId }]).mockResolvedValueOnce([]);
    const enviar = (alteracoes: Partial<typeof dados> = {}) => api.sincronizar(destinatario, ficha.prescricaoId, { ...dados, ...alteracoes });
    const salvo = await enviar();
    expect(salvo).toMatchObject({ ficha: { versao: 1 }, iniciadaEm: dados.iniciadaEm, concluidaEm: dados.concluidaEm });
    expect(tx.versaoPrescricao.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { prescricaoId: ficha.prescricaoId, numero: 1 } }));
    expect(tx.sessaoPrescrita.createMany).toHaveBeenCalledWith({
      data: { id: dados.id, prescricaoId: ficha.prescricaoId, versao: 1, iniciadaEm: publicadaEm }, skipDuplicates: true,
    });
    tx.sessaoPrescrita.findUniqueOrThrow.mockResolvedValue(concluida);
    await expect(enviar()).resolves.toEqual(salvo);
    await expect(enviar({ versao: 2 })).rejects.toBeInstanceOf(ConflictException);
    await expect(enviar({ concluidaEm: '2026-01-01T04:00:00.000Z' })).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.sessaoPrescrita.createMany).toHaveBeenCalledTimes(1);
    expect(tx.sessaoPrescrita.update).toHaveBeenCalledTimes(1);
  });

  it('valida o contrato HTTP dos campos obrigatórios e opcionais', async () => {
    const pipe = buildValidationPipe();
    const body = { type: 'body' as const };
    const id = '019b40b5-47bd-7946-952d-019a69bb7ea4';
    await expect(pipe.transform({ ...publicacao, nome: '  Ficha  ', id, vinculoId: id }, { ...body, metatype: PublicarPrescricaoDto }))
      .resolves.toMatchObject({ nome: 'Ficha' });
    await expect(pipe.transform({ registros }, { ...body, metatype: ConcluirSessaoPrescritaDto })).resolves.toMatchObject({ registros });
    await expect(pipe.transform({ registros: [{ exercicioId: 'agachar', repeticoes: null }] },
      { ...body, metatype: ConcluirSessaoPrescritaDto })).rejects.toBeInstanceOf(BadRequestException);
  });
});
