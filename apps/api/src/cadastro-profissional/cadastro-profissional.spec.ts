import { randomUUID } from 'node:crypto';

import { Prisma } from '@prisma/client';

import type { PrismaService } from '../prisma/prisma.service';
import { buildValidationPipe } from '../validation';

import { CadastroProfissionalController } from './cadastro-profissional.controller';
import { RevisarCadastroProfissionalDto, SolicitarCadastroProfissionalDto } from './cadastro-profissional.dto';
import { CadastroProfissionalModule } from './cadastro-profissional.module';
import { CadastroProfissionalService } from './cadastro-profissional.service';

describe(CadastroProfissionalModule.name, () => {
  const titular = { id: randomUUID() };
  const revisor = { id: randomUUID() };
  const outro = { id: randomUUID() };
  const dados = { nome: 'Pessoa Teste', numeroRegistro: '000001-G/PB', conselhoRegional: 'CREF10/PB' };
  const registro = {
    ...dados,
    userId: titular.id,
    id: randomUUID(),
    estado: 'PENDENTE',
    solicitadoEm: new Date(),
    revisadoEm: null,
    revisorId: null,
  };
  const publico = {
    ...dados,
    id: registro.id,
    estado: registro.estado,
    solicitadoEm: registro.solicitadoEm.toISOString(),
    revisadoEm: null,
  };
  const repo = {
    findUnique: jest.fn(),
    create: jest.fn(),
    findMany: jest.fn(),
    update: jest.fn(),
  };
  const service = new CadastroProfissionalService({ cadastroProfissional: repo } as unknown as PrismaService);
  const controller = new CadastroProfissionalController(service);
  const autorizacaoAnterior = process.env.CADASTRO_PROFISSIONAL_REVISORES;

  beforeEach(() => {
    jest.resetAllMocks();
    process.env.CADASTRO_PROFISSIONAL_REVISORES = ` ${revisor.id}, ${randomUUID()} `;
  });

  afterAll(() => {
    if (autorizacaoAnterior === undefined) delete process.env.CADASTRO_PROFISSIONAL_REVISORES;
    else process.env.CADASTRO_PROFISSIONAL_REVISORES = autorizacaoAnterior;
  });

  it('usa o titular autenticado para ler e escrever e omite metadados internos', async () => {
    repo.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(registro);
    repo.create.mockResolvedValue(registro);
    await expect(controller.consultar(titular)).resolves.toEqual({ pedido: null });
    await expect(controller.solicitar(titular, dados)).resolves.toEqual(publico);
    expect(repo.create).toHaveBeenCalledWith({ data: { ...dados, userId: titular.id } });
    await expect(controller.consultar(titular)).resolves.toEqual({ pedido: publico });
    expect(repo.findUnique).toHaveBeenLastCalledWith({ where: { userId: titular.id } });
  });

  it('trata pedido em duplicidade e propaga falhas de infraestrutura', async () => {
    const falha = new Error('database unavailable');
    repo.create.mockRejectedValueOnce(prismaError('P2002')).mockRejectedValueOnce(falha);
    await expect(controller.solicitar(titular, dados)).rejects.toMatchObject({ status: 409 });
    await expect(controller.solicitar(titular, dados)).rejects.toBe(falha);
  });

  it('exige atribuição de revisor para acessar a fila e registrar resultado', async () => {
    await expect(controller.listarPendentes(outro)).rejects.toMatchObject({ status: 403 });
    await expect(controller.revisar(outro, registro.id, { resultado: 'APROVADO' })).rejects.toMatchObject({ status: 403 });
    expect(repo.findMany).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();

    repo.findMany.mockResolvedValue([registro]);
    await expect(controller.listarPendentes(revisor)).resolves.toEqual([publico]);
    expect(repo.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { estado: 'PENDENTE', userId: { not: revisor.id } },
    }));
    delete process.env.CADASTRO_PROFISSIONAL_REVISORES;
    await expect(controller.listarPendentes(revisor)).rejects.toMatchObject({ status: 403 });
  });

  it('registra o resultado com o ID autenticado e usa uma escrita condicional', async () => {
    const revisadoEm = new Date();
    repo.update.mockResolvedValue({ ...registro, estado: 'APROVADO', revisadoEm, revisorId: revisor.id });
    await expect(controller.revisar(revisor, registro.id, { resultado: 'APROVADO' })).resolves.toEqual({
      ...publico, estado: 'APROVADO', revisadoEm: revisadoEm.toISOString(),
    });
    expect(repo.update).toHaveBeenCalledWith({
      where: { id: registro.id, estado: 'PENDENTE', NOT: { userId: revisor.id } },
      data: { estado: 'APROVADO', revisadoEm: expect.any(Date), revisorId: revisor.id },
    });
  });

  it('distingue revisão inexistente, própria e decidida sem sobrescrever dados', async () => {
    repo.update.mockRejectedValue(prismaError('P2025'));
    repo.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ userId: revisor.id }).mockResolvedValueOnce(registro);
    const decidir = () => controller.revisar(revisor, registro.id, { resultado: 'RECUSADO' });
    await expect(decidir()).rejects.toMatchObject({ status: 404 });
    await expect(decidir()).rejects.toMatchObject({ status: 403 });
    await expect(decidir()).rejects.toMatchObject({ status: 409 });
    const falha = new Error('database unavailable');
    repo.update.mockRejectedValueOnce(falha);
    await expect(decidir()).rejects.toBe(falha);
  });

  it('consulta e exige apenas aprovação profissional vigente no banco', async () => {
    repo.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(registro)
      .mockResolvedValueOnce({ estado: 'RECUSADO' }).mockResolvedValueOnce({ estado: 'APROVADO' });
    await expect(service.estaAprovado(titular.id)).resolves.toBe(false);
    await expect(service.estaAprovado(titular.id)).resolves.toBe(false);
    await expect(service.exigirAprovacao(titular.id)).rejects.toMatchObject({ status: 403 });
    await expect(service.exigirAprovacao(titular.id)).resolves.toBeUndefined();
    expect(repo.findUnique).toHaveBeenLastCalledWith({ where: { userId: titular.id }, select: { estado: true } });
  });

  it('valida a entrada e rejeita adulteração dos dados de revisão', async () => {
    const pipe = buildValidationPipe();
    const solicitacao = { type: 'body', metatype: SolicitarCadastroProfissionalDto } as const;
    const revisao = { type: 'body', metatype: RevisarCadastroProfissionalDto } as const;
    await expect(pipe.transform({ ...dados, nome: ' Pessoa Teste ' }, solicitacao)).resolves.toMatchObject(dados);
    await expect(pipe.transform({ ...dados, numeroRegistro: 2 }, solicitacao)).rejects.toMatchObject({ status: 400 });
    await expect(pipe.transform({ ...dados, conselhoRegional: 'x'.repeat(101) }, solicitacao)).rejects.toMatchObject({ status: 400 });
    await expect(pipe.transform({ resultado: 'PENDENTE' }, revisao)).rejects.toMatchObject({ status: 400 });
    await expect(pipe.transform({ resultado: 'APROVADO', revisorId: outro.id }, revisao)).rejects.toMatchObject({ status: 400 });
  });
});

function prismaError(code: string) {
  return new Prisma.PrismaClientKnownRequestError('Prisma error', { code, clientVersion: 'test' });
}
