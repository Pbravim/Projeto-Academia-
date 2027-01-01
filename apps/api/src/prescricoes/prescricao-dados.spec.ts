import type { AtualizarPrescricao, PublicarPrescricao } from '@academia/contracts';
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { enviadoAosAlunos, recebidoDoPersonal } from '../conta/exportacao/secoes-do-acompanhamento';
import type { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import type { PrismaService } from '../prisma/prisma.service';
import { buildValidationPipe } from '../validation';
import type { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { AtualizarPrescricaoDto, PublicarPrescricaoDto } from './prescricoes.dto';
import { PrescricoesService } from './prescricoes.service';

const completos = { objetivo: 'Ganhar força', vigenciaInicio: '2027-01-05', vigenciaFim: '2027-02-01' };
const gravados = { objetivo: 'Ganhar força', vigenciaInicio: new Date('2027-01-05T00:00:00Z'), vigenciaFim: new Date('2027-02-01T00:00:00Z') };
const semDados = { objetivo: null, vigenciaInicio: null, vigenciaFim: null };
const conteudo = { nome: 'Treino A', exercicioIds: ['supino'] };

const versao = (numero: number, dados: object = semDados) => ({
  prescricaoId: 'ficha', numero, nome: 'Treino A', publicadaEm: new Date('2026-12-01T05:00:00Z'), ...dados,
  prescricao: {
    id: 'ficha', nomeAutor: 'Personal', arquivada: false, estadoRev: 0, retiradaEm: null,
    vinculo: { id: 'vinculo', personalId: 'personal', aluno: { id: 'aluno', name: 'Ana', email: 'ana@example.test' } },
  },
  exercicios: [{ exercicioId: 'supino', ordem: 0, nome: 'Supino', tipo: 'reps_load', recomendacao: null, proprio: false, instrucoes: null, midiaId: null, midiaUrl: null }],
});

function montar({ atual = versao(1), criada = 1, repetida = null as ReturnType<typeof versao> | null } = {}) {
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([{ id: 'ficha', arquivada: false, retiradaEm: null }]),
    cadastroProfissional: { findUniqueOrThrow: jest.fn().mockResolvedValue({ nome: 'Personal' }) },
    prescricao: {
      findUnique: jest.fn().mockResolvedValue({ vinculoId: 'vinculo' }), createMany: jest.fn().mockResolvedValue({ count: criada }),
    },
    exercise: { findMany: jest.fn().mockResolvedValue([{ id: 'supino', name: 'Supino', trackingType: 'reps_load', isCustom: false }]) },
    versaoPrescricao: {
      findFirst: jest.fn().mockResolvedValue(atual), findUnique: jest.fn().mockResolvedValue(repetida),
      create: jest.fn(async ({ data }: { data: { numero: number } & typeof semDados }) => versao(data.numero, {
        objetivo: data.objetivo, vigenciaInicio: data.vigenciaInicio, vigenciaFim: data.vigenciaFim,
      })),
    },
  };
  const prisma = { $transaction: (operar: (cliente: typeof tx) => unknown) => operar(tx) } as unknown as PrismaService;
  const vinculos = { exigirAcompanhamentoDoPersonal: jest.fn() } as unknown as VinculoAcompanhamentoPolicy;
  const service = new PrescricoesService(prisma, {} as PilotoProfissionalService, vinculos);
  return {
    tx,
    publicar: (dados: Partial<PublicarPrescricao> = {}) => service.publicar('personal', { ...conteudo, id: 'ficha', vinculoId: 'vinculo', ...dados }),
    atualizar: (dados: Partial<AtualizarPrescricao> = {}) => service.atualizar('personal', 'ficha', { ...conteudo, versaoBase: 1, ...dados }),
    pelaIa: () => service.publicarVersaoNaTransacao(tx as unknown as Prisma.TransactionClient, 'personal', 'ficha', 1, () => conteudo),
  };
}

describe('objetivo e período da ficha: formato', () => {
  const ids = { id: '11111111-1111-4111-8111-111111111111', vinculoId: '22222222-2222-4222-8222-222222222222' };
  const publicar = (dados: object) => buildValidationPipe().transform({ ...conteudo, ...ids, ...dados }, { type: 'body', metatype: PublicarPrescricaoDto });
  const atualizar = (dados: object) => buildValidationPipe().transform({ ...conteudo, versaoBase: 1, ...dados }, { type: 'body', metatype: AtualizarPrescricaoDto });

  it('aceita os campos, apara o objetivo e trata texto vazio como sem valor', async () => {
    await expect(publicar({ ...completos, objetivo: '  Ganhar força \n' })).resolves.toMatchObject(completos);
    await expect(publicar({ objetivo: '   ' })).resolves.toMatchObject({ objetivo: null });
    await expect(atualizar({ objetivo: null, vigenciaInicio: null, vigenciaFim: null })).resolves.toMatchObject(semDados);
    await expect(publicar({ objetivo: 'a'.repeat(300) })).resolves.toBeDefined();
  });

  it('sem os campos, como manda um app antigo, eles não aparecem', async () => {
    expect(Object.entries(await atualizar({}) as object).filter(([campo, valor]) => campo in completos && valor !== undefined)).toEqual([]);
  });

  it.each([
    { objetivo: 'a'.repeat(301) }, { objetivo: 5 }, { vigenciaInicio: '05/01/2027' }, { vigenciaInicio: '2027-02-30' },
    { vigenciaFim: '2027-01-05T10:00:00Z' }, { vigenciaFim: '0020-01-05' }, { vigenciaFim: '' },
  ])('recusa %j', async (dados) => {
    await expect(publicar(dados)).rejects.toBeInstanceOf(BadRequestException);
    await expect(atualizar(dados)).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('objetivo e período da ficha: publicação', () => {
  it('grava na versão e devolve as datas sem hora; sem valor, o campo não aparece', async () => {
    const { tx, publicar } = montar();
    await expect(publicar(completos)).resolves.toMatchObject(completos);
    expect(tx.versaoPrescricao.create.mock.calls[0][0].data).toMatchObject(gravados);
    const ficha = await publicar({ vigenciaFim: '2027-02-01' });
    expect(ficha.vigenciaFim).toBe('2027-02-01');
    expect(ficha).not.toHaveProperty('objetivo');
    expect(ficha).not.toHaveProperty('vigenciaInicio');
  });

  it('numa versão nova, campo ausente mantém o valor anterior, e null apaga só aquele', async () => {
    const atual = versao(1, gravados);
    await expect(montar({ atual }).atualizar()).resolves.toMatchObject({ versao: 2, ...completos });
    const semObjetivo = await montar({ atual }).atualizar({ objetivo: null });
    expect(semObjetivo).not.toHaveProperty('objetivo');
    expect(semObjetivo).toMatchObject({ vigenciaInicio: '2027-01-05', vigenciaFim: '2027-02-01' });
  });

  it('a alteração aprovada na avaliação por IA preserva os campos', async () => {
    await expect(montar({ atual: versao(1, gravados) }).pelaIa()).resolves.toMatchObject({ versao: 2, ...completos });
  });

  it('recusa fim antes do início, também contra a data mantida da versão anterior; o mesmo dia vale', async () => {
    const { tx, publicar } = montar();
    await expect(publicar({ vigenciaInicio: '2027-02-02', vigenciaFim: '2027-02-01' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(montar({ atual: versao(1, gravados) }).atualizar({ vigenciaInicio: '2027-03-01' })).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.versaoPrescricao.create).not.toHaveBeenCalled();
    await expect(publicar({ vigenciaInicio: '2027-02-01', vigenciaFim: '2027-02-01' })).resolves.toBeDefined();
  });
});

describe('objetivo e período da ficha: repetição de um pedido', () => {
  it('repetir a primeira publicação devolve a mesma ficha; mudar um dos campos é outro conteúdo', async () => {
    const { publicar } = montar({ criada: 0, atual: versao(1, gravados) });
    await expect(publicar(completos)).resolves.toMatchObject({ versao: 1, ...completos });
    await expect(publicar({ ...completos, objetivo: 'Outro' })).rejects.toBeInstanceOf(ConflictException);
    await expect(publicar({ ...completos, vigenciaFim: '2027-02-02' })).rejects.toBeInstanceOf(ConflictException);
    await expect(publicar()).rejects.toBeInstanceOf(ConflictException);
  });

  it('repetir uma versão nova compara os campos enviados; o app antigo não compara o que não manda', async () => {
    const { tx, atualizar } = montar({ atual: versao(2, gravados), repetida: versao(2, gravados) });
    await expect(atualizar(completos)).resolves.toMatchObject({ versao: 2 });
    await expect(atualizar()).resolves.toMatchObject({ versao: 2, ...completos });
    await expect(atualizar({ ...completos, vigenciaInicio: null })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.versaoPrescricao.create).not.toHaveBeenCalled();
  });
});

it('a exportação da conta leva os campos, para o aluno e para o personal', async () => {
  const findMany = jest.fn(async (_args: { select: { versoes: { select: object } } }) => []);
  const vazio = { findMany: async () => [] };
  const tx = new Proxy({ $queryRaw: async () => [] }, {
    get: (alvo, modelo: string) => modelo === 'prescricao' ? { findMany } : modelo in alvo ? alvo[modelo as '$queryRaw'] : vazio,
  }) as never;
  await recebidoDoPersonal(tx, 'conta');
  await enviadoAosAlunos(tx, 'conta', []);
  expect(findMany.mock.calls).toHaveLength(2);
  for (const [{ select }] of findMany.mock.calls) {
    expect(select.versoes.select).toMatchObject({ objetivo: true, vigenciaInicio: true, vigenciaFim: true });
  }
});
