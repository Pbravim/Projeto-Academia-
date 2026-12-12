import { randomUUID } from 'node:crypto';

import type { Prisma } from '@prisma/client';

import type { CadastroProfissionalService } from '../cadastro-profissional/cadastro-profissional.service';
import type { PrismaService } from '../prisma/prisma.service';

import { PilotoProfissionalController } from './piloto-profissional.controller';
import { PilotoProfissionalService } from './piloto-profissional.service';

describe('PilotoProfissional', () => {
  const titular = { id: randomUUID() };
  const operadora = { id: randomUUID() };
  const segundoOperador = { id: randomUUID() };
  const liberacao = {
    id: 1,
    userId: titular.id,
    concedidoPor: operadora.id,
    concedidoEm: new Date('2026-11-25T10:00:00Z'),
    revogadoPor: null,
    revogadoEm: null,
  };
  const registro = {
    concedidoPor: operadora.id,
    concedidoEm: '2026-11-25T10:00:00.000Z',
    revogadoPor: null,
    revogadoEm: null,
  };
  const ambienteAnterior = process.env.PILOTO_PROFISSIONAL_EQUIPE;
  const tx = {
    $queryRaw: jest.fn(),
    liberacaoPilotoProfissional: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
  };
  const prisma = {
    $transaction: jest.fn(),
    user: { findFirst: jest.fn(), findUnique: jest.fn() },
  };
  const cadastro = { podeAtender: jest.fn() };
  const service = new PilotoProfissionalService(prisma as unknown as PrismaService, cadastro as unknown as CadastroProfissionalService);
  const controller = new PilotoProfissionalController(service);

  beforeEach(() => {
    jest.resetAllMocks();
    process.env.PILOTO_PROFISSIONAL_EQUIPE = ` ${operadora.id}, ${segundoOperador.id} `;
    prisma.$transaction.mockImplementation((operacoes) => (
      typeof operacoes === 'function' ? operacoes(tx) : Promise.all(operacoes)
    ));
  });

  afterAll(() => {
    if (ambienteAnterior === undefined) delete process.env.PILOTO_PROFISSIONAL_EQUIPE;
    else process.env.PILOTO_PROFISSIONAL_EQUIPE = ambienteAnterior;
  });

  function prepararConta(estado: string | null, ultimaLiberacao: typeof liberacao | null) {
    tx.$queryRaw.mockResolvedValueOnce([titular]).mockResolvedValueOnce(estado ? [{ estado }] : []);
    tx.liberacaoPilotoProfissional.findFirst.mockResolvedValueOnce(ultimaLiberacao);
  }

  it('consulta e exige aprovação e liberação ativa para o ID autenticado', async () => {
    const aprovado = { cadastroProfissional: { estado: 'APROVADO', aprovadoEm: null } };
    prisma.user.findFirst.mockResolvedValueOnce(aprovado).mockResolvedValueOnce(null).mockResolvedValueOnce(aprovado);
    await expect(controller.consultar(titular)).resolves.toEqual({ acessoLiberado: true });
    await expect(service.exigirAcesso(titular.id)).rejects.toMatchObject({ status: 403 });
    await expect(service.exigirAcesso(titular.id)).resolves.toBeUndefined();
    expect(prisma.user.findFirst).toHaveBeenCalledWith({
      where: {
        id: titular.id,
        liberacoesPilotoProfissional: { some: { revogadoEm: null } },
      },
      select: { cadastroProfissional: { select: { estado: true, aprovadoEm: true } } },
    });
  });

  it('exige liberação ativa e consulta a política de atendimento dentro da transação', async () => {
    const transacao = tx as unknown as Prisma.TransactionClient;
    tx.$queryRaw.mockResolvedValueOnce([titular]).mockResolvedValueOnce([]);
    await expect(service.exigirAtendimento(titular.id, transacao)).rejects.toMatchObject({ status: 403 });
    expect(cadastro.podeAtender).not.toHaveBeenCalled();

    tx.$queryRaw.mockResolvedValue([liberacao]);
    cadastro.podeAtender.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await expect(service.exigirAtendimento(titular.id, transacao)).rejects.toMatchObject({ status: 403 });
    await expect(service.exigirAtendimento(titular.id, transacao)).resolves.toBeUndefined();
    expect(cadastro.podeAtender).toHaveBeenLastCalledWith(titular.id, transacao);
  });

  it('mantém a consulta durante a revalidação e exige CIP vigente para nova ação', async () => {
    prisma.user.findFirst.mockResolvedValue({ cadastroProfissional: { estado: 'PENDENTE', aprovadoEm: new Date() } });
    await expect(controller.consultar(titular)).resolves.toEqual({ acessoLiberado: true });
    cadastro.podeAtender.mockResolvedValue(false);
    await expect(service.podeAtender(titular.id)).resolves.toBe(false);
  });

  it('exige permissão da equipe antes de consultar ou alterar o banco', async () => {
    delete process.env.PILOTO_PROFISSIONAL_EQUIPE;
    await expect(controller.consultarEquipe(operadora, titular.id)).rejects.toMatchObject({ status: 403 });
    await expect(controller.conceder(operadora, titular.id)).rejects.toMatchObject({ status: 403 });
    await expect(controller.revogar(operadora, titular.id)).rejects.toMatchObject({ status: 403 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('retorna 404 para uma conta ausente em consulta e alteração pela equipe', async () => {
    prisma.user.findUnique.mockResolvedValueOnce(null);
    tx.$queryRaw.mockResolvedValueOnce([]);
    await expect(controller.consultarEquipe(operadora, titular.id)).rejects.toMatchObject({ status: 404 });
    await expect(controller.conceder(operadora, titular.id)).rejects.toMatchObject({ status: 404 });
  });

  it('distingue conta sem cadastro e cadastro aprovado com liberação na consulta administrativa', async () => {
    prisma.user.findUnique.mockResolvedValueOnce({ cadastroProfissional: null, liberacoesPilotoProfissional: [] });
    prisma.user.findUnique.mockResolvedValueOnce({ cadastroProfissional: { estado: 'APROVADO' }, liberacoesPilotoProfissional: [liberacao] });
    await expect(controller.consultarEquipe(operadora, titular.id)).resolves.toEqual({
      userId: titular.id, estadoCadastro: null, acessoLiberado: false, ultimaLiberacao: null,
    });
    await expect(controller.consultarEquipe(operadora, titular.id)).resolves.toEqual({
      userId: titular.id, estadoCadastro: 'APROVADO', acessoLiberado: true, ultimaLiberacao: registro,
    });
  });

  it('recusa concessão sem aprovação mesmo com operador autorizado', async () => {
    prepararConta('PENDENTE', null);
    await expect(controller.conceder(operadora, titular.id)).rejects.toMatchObject({ status: 403 });
    expect(tx.liberacaoPilotoProfissional.create).not.toHaveBeenCalled();
  });

  it('concede com o ID do operador e preserva os dados ao receber outra concessão', async () => {
    prepararConta('APROVADO', null);
    prepararConta('APROVADO', liberacao);
    tx.liberacaoPilotoProfissional.create.mockResolvedValueOnce(liberacao);
    const primeira = await controller.conceder(operadora, titular.id);
    expect(primeira).toMatchObject({ acessoLiberado: true, ultimaLiberacao: registro });
    await expect(controller.conceder(segundoOperador, titular.id)).resolves.toEqual(primeira);
    expect(tx.liberacaoPilotoProfissional.create).toHaveBeenCalledTimes(1);
    expect(tx.liberacaoPilotoProfissional.create).toHaveBeenCalledWith({
      data: { userId: titular.id, concedidoPor: operadora.id, concedidoEm: expect.any(Date) },
    });
  });

  it('revoga uma liberação mesmo sem aprovação atual e preserva os dados de concessão', async () => {
    prepararConta(null, liberacao);
    tx.liberacaoPilotoProfissional.update.mockResolvedValueOnce({
      ...liberacao, revogadoPor: segundoOperador.id, revogadoEm: new Date('2026-11-25T11:00:00Z'),
    });
    await expect(controller.revogar(segundoOperador, titular.id)).resolves.toEqual({
      userId: titular.id,
      estadoCadastro: null,
      acessoLiberado: false,
      ultimaLiberacao: { ...registro, revogadoPor: segundoOperador.id, revogadoEm: '2026-11-25T11:00:00.000Z' },
    });
    expect(tx.liberacaoPilotoProfissional.update).toHaveBeenCalledWith({
      where: { id: liberacao.id }, data: { revogadoPor: segundoOperador.id, revogadoEm: expect.any(Date) },
    });
  });
});
