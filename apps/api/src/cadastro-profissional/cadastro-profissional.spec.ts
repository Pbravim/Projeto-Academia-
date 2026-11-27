import { randomUUID } from 'node:crypto';

import { Prisma } from '@prisma/client';

import type { PrismaService } from '../prisma/prisma.service';
import { buildValidationPipe } from '../validation';

import { CadastroProfissionalController } from './cadastro-profissional.controller';
import { RevisarCadastroProfissionalDto, SolicitarCadastroProfissionalDto } from './cadastro-profissional.dto';
import { CadastroProfissionalModule } from './cadastro-profissional.module';
import { CadastroProfissionalService } from './cadastro-profissional.service';
import { LIMITE_CIP_BYTES, validarCip } from './cip';
import * as relogioCref from './revalidacao-cref';

describe(CadastroProfissionalModule.name, () => {
  const titular = { id: randomUUID() };
  const revisor = { id: randomUUID() };
  const outro = { id: randomUUID() };
  const validadeCip = '2099-12-31';
  const dados = { nome: 'Pessoa Teste', numeroRegistro: '000001-G/PB', conselhoRegional: 'CREF10/PB' };
  const registro = {
    ...dados,
    userId: titular.id,
    id: randomUUID(),
    estado: 'PENDENTE',
    solicitadoEm: new Date(),
    revisadoEm: null,
    revisorId: null,
    rodada: 1,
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
    updateMany: jest.fn(),
  };
  const cipRepo = { findFirst: jest.fn(), upsert: jest.fn(), deleteMany: jest.fn() };
  const db = { cadastroProfissional: repo, cipCadastroProfissional: cipRepo };
  const service = new CadastroProfissionalService({
    ...db,
    $transaction: (operation: (tx: typeof db) => unknown) => operation(db),
  } as unknown as PrismaService);
  const controller = new CadastroProfissionalController(service);
  const autorizacaoAnterior = process.env.CADASTRO_PROFISSIONAL_REVISORES;

  beforeEach(() => {
    jest.resetAllMocks();
    process.env.CADASTRO_PROFISSIONAL_REVISORES = ` ${revisor.id}, ${randomUUID()} `;
  });

  afterEach(() => jest.restoreAllMocks());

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
    expect(repo.findUnique).toHaveBeenLastCalledWith({
      where: { userId: titular.id }, include: { cip: { select: { cadastroId: true } } },
    });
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
    const validade = new Date(validadeCip);
    const revisaoAnualEm = new Date('2098-12-31');
    repo.update.mockResolvedValue({
      ...registro, estado: 'APROVADO', revisadoEm, revisorId: revisor.id, validadeCip: validade, revisaoAnualEm,
    });
    await expect(controller.revisar(revisor, registro.id, { resultado: 'APROVADO', validadeCip })).resolves.toEqual({
      ...publico, estado: 'APROVADO', revisadoEm: revisadoEm.toISOString(),
      acessoProfissional: 'ATENDIMENTO', validadeCip, revisaoAnualEm: '2098-12-31',
    });
    expect(repo.update).toHaveBeenCalledWith({
      where: { id: registro.id, estado: 'PENDENTE', rodada: 1, NOT: { userId: revisor.id } },
      data: {
        estado: 'APROVADO', revisadoEm: expect.any(Date), revisorId: revisor.id,
        aprovadoEm: expect.any(Date), validadeAnalisada: validade, validadeCip: validade, revisaoAnualEm: expect.any(Date),
      },
      include: { cip: { select: { cadastroId: true } } },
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
    expect(repo.findUnique).toHaveBeenLastCalledWith({
      where: { userId: titular.id }, select: { estado: true, aprovadoEm: true, validadeCip: true },
    });
  });

  it('consulta a vigência a cada autorização mesmo quando usa o cliente de uma transação', async () => {
    const relogio = jest.spyOn(relogioCref, 'agoraCref').mockReturnValue(new Date('2030-06-02T02:59:59.999Z'));
    repo.findUnique.mockResolvedValue({
      ...registro, estado: 'PENDENTE', aprovadoEm: new Date('2030-05-20'), validadeCip: new Date('2030-06-01'),
    });
    await expect(service.exigirAtendimento(titular.id, db as unknown as Prisma.TransactionClient)).resolves.toBeUndefined();
    relogio.mockReturnValue(new Date('2030-06-02T03:00:00Z'));
    await expect(service.exigirAtendimento(titular.id)).rejects.toMatchObject({ status: 403 });
    await expect(service.exigirAprovacao(titular.id)).resolves.toBeUndefined();
    repo.findUnique.mockResolvedValue(null);
    await expect(service.podeAtender(titular.id)).resolves.toBe(false);
  });

  it('pagina a fila e diferencia aprovação antiga, revisão anual e carteira vencida', async () => {
    jest.spyOn(relogioCref, 'agoraCref').mockReturnValue(new Date('2030-06-30T12:00:00Z'));
    const base = { ...registro, estado: 'APROVADO', revisaoAnualEm: new Date('2030-06-30') };
    const faltamDatas = Array.from({ length: 48 }, () => ({ ...base, id: randomUUID(), validadeCip: null }));
    const vencido = { ...base, id: randomUUID(), validadeCip: new Date('2030-06-29') };
    const anual = { ...base, id: randomUUID(), validadeCip: new Date('2031-01-01') };
    repo.findMany.mockResolvedValueOnce([...faltamDatas, vencido, anual, base]).mockResolvedValueOnce([]);
    await expect(controller.listarRevalidacoes(outro)).rejects.toMatchObject({ status: 403 });
    const pagina = await controller.listarRevalidacoes(revisor);
    expect(pagina.pedidos).toHaveLength(50);
    expect(pagina.proximoCursor).toBe(anual.id);
    expect(pagina.pedidos).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: faltamDatas[0].id, motivoRevalidacao: 'SEM_VALIDADE', acessoProfissional: 'CONSULTA' }),
      expect.objectContaining({ id: vencido.id, motivoRevalidacao: 'VENCIMENTO', acessoProfissional: 'CONSULTA' }),
      expect.objectContaining({ id: anual.id, motivoRevalidacao: 'ANUAL', acessoProfissional: 'ATENDIMENTO' }),
    ]));
    await expect(controller.listarRevalidacoes(revisor, anual.id)).resolves.toEqual({ pedidos: [] });
    const hoje = new Date('2030-06-30');
    expect(repo.findMany).toHaveBeenLastCalledWith({
      where: {
        estado: 'APROVADO', userId: { not: revisor.id }, id: { gt: anual.id },
        OR: [{ validadeCip: null }, { validadeCip: { lt: hoje } }, { revisaoAnualEm: { lte: hoje } }],
      },
      orderBy: { id: 'asc' },
      take: 51,
      include: { cip: { select: { cadastroId: true } } },
    });
  });

  it.each([undefined, '2030-02-29', '2030-05-31'])('rejeita aprovação com validade %s', async (validadeInvalida) => {
    jest.spyOn(relogioCref, 'agoraCref').mockReturnValue(new Date('2030-06-01T12:00:00Z'));
    await expect(controller.revisar(revisor, registro.id, { resultado: 'APROVADO', validadeCip: validadeInvalida }))
      .rejects.toMatchObject({ status: 400 });
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('registra a validade analisada na recusa e revoga a vigência anterior', async () => {
    repo.update.mockResolvedValue({ ...registro, estado: 'RECUSADO', aprovadoEm: new Date() });
    await controller.revisar(revisor, registro.id, { resultado: 'RECUSADO', validadeCip });
    expect(repo.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ validadeAnalisada: new Date(validadeCip), validadeCip: null, revisaoAnualEm: null }),
    }));
  });

  it('agenda a primeira revisão anual em 28 de fevereiro quando o aniversário não tem 29', async () => {
    jest.spyOn(relogioCref, 'agoraCref').mockReturnValue(new Date('2032-02-29T12:00:00Z'));
    repo.update.mockResolvedValue({ ...registro, estado: 'APROVADO', validadeCip: new Date(validadeCip) });
    await controller.revisar(revisor, registro.id, { resultado: 'APROVADO', validadeCip });
    expect(repo.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ revisaoAnualEm: new Date('2033-02-28') }),
    }));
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

  it('exige o anexo solicitado e sincroniza uma reapresentação com a CIP', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aBNsAAAAASUVORK5CYII=', 'base64');
    const entrada = { ...dados, rodada: 1 };
    const solicitada = { ...registro, estado: 'CIP_SOLICITADA', motivo: 'Envie a CIP.' };
    repo.updateMany.mockResolvedValue({ count: 1 });
    repo.findUnique.mockResolvedValueOnce(solicitada).mockResolvedValueOnce(solicitada)
      .mockResolvedValueOnce({ ...registro, rodada: 2 });
    await expect(controller.reapresentar(titular, entrada)).rejects.toMatchObject({ status: 400 });
    await expect(controller.reapresentar(titular, entrada, { mimetype: 'image/png', buffer: png }))
      .resolves.toEqual({ ...publico, rodada: 2, temCip: true });
    expect(cipRepo.upsert).toHaveBeenCalledWith({
      where: { cadastroId: registro.id },
      create: { cadastroId: registro.id, tipo: 'image/png', conteudo: png },
      update: { tipo: 'image/png', conteudo: png },
      select: { cadastroId: true },
    });
  });

  it('mantém o anexo atual em uma reapresentação sem substituição e rejeita rodadas antigas', async () => {
    repo.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValue({ count: 0 });
    repo.findUnique.mockResolvedValueOnce({ ...registro, estado: 'DEVOLVIDO', rodada: 2 })
      .mockResolvedValueOnce({ ...registro, rodada: 3, cip: { cadastroId: registro.id } })
      .mockResolvedValueOnce({ ...registro, rodada: 3 })
      .mockResolvedValueOnce({ ...registro, estado: 'DEVOLVIDO', rodada: 2 })
      .mockResolvedValueOnce(null);
    await expect(controller.reapresentar(titular, { ...dados, rodada: 2 }))
      .resolves.toEqual({ ...publico, rodada: 3, temCip: true });
    await expect(controller.reapresentar(titular, { ...dados, rodada: 2 })).rejects.toMatchObject({ status: 409 });
    await expect(controller.reapresentar(titular, { ...dados, rodada: 2 })).rejects.toMatchObject({ status: 409 });
    await expect(controller.reapresentar(outro, { ...dados, rodada: 2 })).rejects.toMatchObject({ status: 404 });
    expect(cipRepo.upsert).not.toHaveBeenCalled();
  });

  it('omite o erro original do armazenamento da CIP', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aBNsAAAAASUVORK5CYII=', 'base64');
    repo.updateMany.mockResolvedValue({ count: 1 });
    repo.findUnique.mockResolvedValueOnce({ ...registro, estado: 'RECUSADO' }).mockResolvedValueOnce({ ...registro, rodada: 2 });
    cipRepo.upsert.mockRejectedValue(new Error('Detalhes confidenciais'));
    await expect(controller.reapresentar(titular, { ...dados, rodada: 1 }, { mimetype: 'image/png', buffer: png }))
      .rejects.toMatchObject({ status: 500, message: 'Não foi possível armazenar a CIP.', cause: undefined });
  });

  it('abre apenas o conteúdo autorizado e exclui a CIP no encerramento', async () => {
    cipRepo.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ tipo: 'image/jpeg', conteudo: Buffer.from([1]) });
    await expect(controller.abrirCip(outro, registro.id)).rejects.toMatchObject({ status: 404 });
    const imagem = await controller.abrirCip(revisor, registro.id);
    expect(imagem.getHeaders()).toEqual({ type: 'image/jpeg', disposition: 'inline; filename="cip.jpg"', length: 1 });
    expect(cipRepo.findFirst).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: { cadastroId: registro.id, cadastro: { userId: outro.id, estado: { not: 'ENCERRADO' } } },
    }));

    const encerradoEm = new Date();
    repo.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValue({ count: 0 });
    repo.findUnique.mockResolvedValueOnce({ ...registro, estado: 'ENCERRADO', encerradoEm })
      .mockResolvedValueOnce({ ...registro, estado: 'ENCERRADO', encerradoEm })
      .mockResolvedValueOnce(null);
    const fechado = { ...publico, estado: 'ENCERRADO', encerradoEm: encerradoEm.toISOString() };
    await expect(controller.encerrar(titular)).resolves.toEqual(fechado);
    await expect(controller.encerrar(titular)).resolves.toEqual(fechado);
    await expect(controller.encerrar(outro)).rejects.toMatchObject({ status: 404 });
    expect(cipRepo.deleteMany).toHaveBeenCalledTimes(1);
    expect(cipRepo.deleteMany).toHaveBeenCalledWith({ where: { cadastroId: registro.id } });
  });

  it('rejeita conteúdo que não corresponde ao MIME e arquivos acima do limite', () => {
    expect(() => validarCip({ mimetype: 'image/jpeg', buffer: Buffer.from('not an image') })).toThrow(
      'Anexe uma imagem válida',
    );
    expect(() => validarCip({ mimetype: 'image/png', buffer: Buffer.alloc(LIMITE_CIP_BYTES + 1) })).toThrow(
      'A CIP deve ter até 5 MiB',
    );
  });
});

function prismaError(code: string) {
  return new Prisma.PrismaClientKnownRequestError('Prisma error', { code, clientVersion: 'test' });
}
