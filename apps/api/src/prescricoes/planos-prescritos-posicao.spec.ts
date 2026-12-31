import type { BlocoPrescrito, PosicaoDoAlunoNoPlano } from '@academia/contracts';
import { BadRequestException, ConflictException } from '@nestjs/common';

import type { PrismaService } from '../prisma/prisma.service';
import { buildValidationPipe } from '../validation';
import type { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { diasDaSemana, mudouEstrutura, validarPosicao } from './plano-prescrito-conteudo';
import { AtualizarPlanoPrescritoDto, PublicarPlanoPrescritoDto } from './planos-prescritos.dto';
import { PlanosPrescritosService } from './planos-prescritos.service';

const ID = '5f0c9a52-6a37-4d4e-9d0f-1c5b9f3d7a11';
const VINCULO = '0b1f4a1e-9f0e-4d55-8a35-0f6d1d2c3b4a';

const semana = () => diasDaSemana.map((dia) => ({ dia, prescricaoId: null }));
const bloco = (nome: string, semanas: number | null = 4): BlocoPrescrito =>
  ({ nome, objetivo: 'hipertrofia', semanas, regra: 'dupla', dias: semana() });
const plano = (blocos = [bloco('A'), bloco('B'), bloco('C', null)]) => ({ nome: 'Ciclo', blocos });

describe('posição do aluno: entrada', () => {
  const pipe = buildValidationPipe();
  const atualizar = (over: object) => pipe.transform({ ...plano(), versaoBase: 1, ...over }, { type: 'body', metatype: AtualizarPlanoPrescritoDto });

  it('é opcional na atualização e chega como foi enviada', async () => {
    await expect(atualizar({})).resolves.not.toHaveProperty('posicaoDoAluno');
    await expect(atualizar({ posicaoDoAluno: { bloco: 1, semana: 2 } })).resolves.toMatchObject({ posicaoDoAluno: { bloco: 1, semana: 2 } });
  });

  it.each([[null], ['1:2'], [[1, 2]]])('recusa %j, que não é um objeto', async (posicaoDoAluno) => {
    await expect(atualizar({ posicaoDoAluno })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('a primeira publicação não aceita posição', async () => {
    const corpo = { id: ID, vinculoId: VINCULO, ...plano(), posicaoDoAluno: { bloco: 0, semana: 1 } };
    await expect(pipe.transform(corpo, { type: 'body', metatype: PublicarPlanoPrescritoDto })).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each([
    [{ bloco: 0, semana: 1 }], [{ bloco: 0, semana: 4 }], [{ bloco: 2, semana: 1 }], [{ bloco: 2, semana: 520 }],
  ])('aceita %j', (posicao) => {
    expect(() => validarPosicao(posicao, plano())).not.toThrow();
  });

  it.each([
    [{ bloco: -1, semana: 1 }], [{ bloco: 3, semana: 1 }], [{ bloco: 0.5, semana: 1 }], [{ bloco: '0', semana: 1 }],
    [{ bloco: 0, semana: 0 }], [{ bloco: 0, semana: 5 }], [{ bloco: 0, semana: 1.5 }], [{ bloco: 0 }], [{}],
    [{ bloco: 2, semana: 521 }], [{ bloco: 0, semana: 1, dia: 'seg' }],
  ])('recusa %j', (posicao) => {
    expect(() => validarPosicao(posicao as PosicaoDoAlunoNoPlano, plano())).toThrow(BadRequestException);
  });
});

interface Linha {
  id: string; versao: number; vinculoId: string; nomePersonal: string; publicadoEm: Date; nome: string; blocos: unknown;
  posicaoBloco?: number; posicaoSemana?: number; posicaoDesde?: number;
}

function montar() {
  const linhas: Linha[] = [];
  const vigentePrimeiro = () => [...linhas].sort((a, b) => b.versao - a.versao);
  const tx = {
    cadastroProfissional: { findUniqueOrThrow: jest.fn().mockResolvedValue({ nome: 'Marina' }) },
    planoPrescrito: {
      findUnique: jest.fn().mockImplementation(async ({ where }: { where: { id_versao: { versao: number } } }) =>
        linhas.find((l) => l.versao === where.id_versao.versao) ?? null),
      findFirst: jest.fn().mockImplementation(async () => vigentePrimeiro()[0] ?? null),
      findMany: jest.fn().mockImplementation(async () => vigentePrimeiro().slice(0, 1)),
      create: jest.fn().mockImplementation(async ({ data }: { data: Omit<Linha, 'publicadoEm'> }) => {
        const linha = { ...data, publicadoEm: new Date('2026-12-31T10:00:00.000Z') };
        linhas.push(linha);
        return linha;
      }),
    },
  };
  const prisma = { ...tx, $transaction: jest.fn().mockImplementation(async (fn: (cliente: typeof tx) => unknown) => fn(tx)) };
  const vinculos = { exigirAcompanhamentoDoPersonal: jest.fn().mockResolvedValue({}) };
  const service = new PlanosPrescritosService(prisma as unknown as PrismaService, vinculos as unknown as VinculoAcompanhamentoPolicy);
  return { service, linhas };
}

describe('posição do aluno: persistência', () => {
  const publicar = async () => {
    const cenario = montar();
    await cenario.service.publicar('personal', { id: ID, vinculoId: VINCULO, ...plano() });
    return cenario;
  };
  const posicaoDoAluno = { bloco: 0, semana: 2 };
  const comOrigem = { ...posicaoDoAluno, desdeVersao: 2 };
  const mesmos = (versaoBase: number, blocos = [bloco('B'), bloco('C')]) => ({ ...plano(blocos), versaoBase });
  const nova = { ...plano([bloco('B'), bloco('C')]), versaoBase: 1, posicaoDoAluno };

  it('é guardada com a versão e entregue ao aluno', async () => {
    const { service, linhas } = await publicar();
    await expect(service.atualizar('personal', ID, nova)).resolves.toMatchObject({ versao: 2, posicaoDoAluno: comOrigem });
    expect(linhas[1]).toMatchObject({ posicaoBloco: 0, posicaoSemana: 2, posicaoDesde: 2 });
    expect(linhas[0]).not.toHaveProperty('posicaoBloco');
    const [recebido] = await service.recebidos('aluno');
    expect(recebido.posicaoDoAluno).toEqual(comOrigem);
  });

  it('as versões sem pergunta herdam a posição e a versão de origem', async () => {
    const { service, linhas } = await publicar();
    await service.atualizar('personal', ID, nova);
    await service.atualizar('personal', ID, { ...mesmos(2), nome: 'Outro' });
    // Renomear um bloco e acrescentar outro no fim não mexem nos que existiam.
    await service.atualizar('personal', ID, mesmos(3, [bloco('Base'), bloco('C'), bloco('D')]));
    expect(linhas.slice(1).map((l) => [l.versao, l.posicaoBloco, l.posicaoSemana, l.posicaoDesde])).toEqual([[2, 0, 2, 2], [3, 0, 2, 2], [4, 0, 2, 2]]);
    const [recebido] = await service.recebidos('aluno');
    expect(recebido).toMatchObject({ versao: 4, posicaoDoAluno: comOrigem });
  });

  it('uma escolha nova troca a origem', async () => {
    const { service } = await publicar();
    await service.atualizar('personal', ID, nova);
    await expect(service.atualizar('personal', ID, { ...mesmos(2, [bloco('C')]), posicaoDoAluno: { bloco: 0, semana: 1 } }))
      .resolves.toMatchObject({ posicaoDoAluno: { bloco: 0, semana: 1, desdeVersao: 3 } });
  });

  it('sem posição anterior nada é herdado nem exigido', async () => {
    const { service, linhas } = await publicar();
    await service.atualizar('personal', ID, mesmos(1, [bloco('C', 6)]));
    expect(linhas[1]).not.toHaveProperty('posicaoBloco');
    const [recebido] = await service.recebidos('aluno');
    expect(recebido).not.toHaveProperty('posicaoDoAluno');
  });

  it.each([
    ['um bloco a menos', [bloco('B')]],
    ['outra duração', [bloco('B', 2), bloco('C')]],
    ['blocos trocados de lugar', [bloco('C'), bloco('B')]],
    ['bloco no meio', [bloco('B'), bloco('Novo'), bloco('C')]],
    ['último sem fim', [bloco('B'), bloco('C', null)]],
  ])('com posição a herdar, %s sem posição é recusado', async (_caso, blocos) => {
    const { service, linhas } = await publicar();
    await service.atualizar('personal', ID, nova);
    await expect(service.atualizar('personal', ID, mesmos(2, blocos))).rejects.toMatchObject({
      response: { statusCode: 400, code: 'POSICAO_DO_ALUNO_OBRIGATORIA' },
    });
    expect(linhas).toHaveLength(2);
    await expect(service.atualizar('personal', ID, { ...mesmos(2, blocos), posicaoDoAluno: { bloco: 0, semana: 1 } }))
      .resolves.toMatchObject({ versao: 3 });
  });

  it('nomes repetidos: renomear um deles não conta como mudança de lugar', () => {
    expect(mudouEstrutura([bloco('X'), bloco('X')], [bloco('Y'), bloco('X')])).toBe(false);
    expect(mudouEstrutura([bloco('A'), bloco('B')], [bloco('A'), bloco('B'), bloco('A')])).toBe(false);
  });

  it('reenvio devolve a vigente; o mesmo conteúdo com outra posição é conflito', async () => {
    const { service, linhas } = await publicar();
    await service.atualizar('personal', ID, nova);
    await expect(service.atualizar('personal', ID, nova)).resolves.toMatchObject({ versao: 2 });
    await expect(service.atualizar('personal', ID, { ...nova, posicaoDoAluno: undefined })).resolves.toMatchObject({ versao: 2 });
    await expect(service.atualizar('personal', ID, { ...nova, posicaoDoAluno: { bloco: 1, semana: 2 } })).rejects.toBeInstanceOf(ConflictException);
    await expect(service.atualizar('personal', ID, { ...nova, posicaoDoAluno: { bloco: 0, semana: 3 } })).rejects.toBeInstanceOf(ConflictException);
    expect(linhas).toHaveLength(2);
  });

  it('posição que não existe nos blocos enviados não publica', async () => {
    const { service, linhas } = await publicar();
    await expect(service.atualizar('personal', ID, { ...nova, posicaoDoAluno: { bloco: 2, semana: 1 } })).rejects.toBeInstanceOf(BadRequestException);
    expect(linhas).toHaveLength(1);
  });
});
