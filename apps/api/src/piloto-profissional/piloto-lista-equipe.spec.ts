import { randomUUID } from 'node:crypto';

import type { CadastroProfissionalService } from '../cadastro-profissional/cadastro-profissional.service';
import type { PapeisService } from '../papeis/papeis.service';
import type { PrismaService } from '../prisma/prisma.service';

import { PilotoProfissionalController } from './piloto-profissional.controller';
import { PilotoProfissionalService } from './piloto-profissional.service';

describe('PilotoProfissional: lista da equipe', () => {
  const operadora = { id: randomUUID() };
  const ambienteAnterior = process.env.PILOTO_PROFISSIONAL_EQUIPE;
  const prisma = { cadastroProfissional: { findMany: jest.fn() } };
  const papeis = { ehAdministrador: jest.fn() };
  const service = new PilotoProfissionalService(
    prisma as unknown as PrismaService, {} as CadastroProfissionalService, papeis as unknown as PapeisService,
  );
  const controller = new PilotoProfissionalController(service);

  const cadastro = (over: Record<string, unknown> = {}) => ({
    id: randomUUID(), userId: randomUUID(), nome: 'Ana Lima', numeroRegistro: '012345-G/SP', conselhoRegional: 'CREF4/SP',
    estado: 'APROVADO', aprovadoEm: new Date('2026-11-01T10:00:00Z'),
    user: { liberacoesPilotoProfissional: [] as unknown[] }, ...over,
  });
  const liberacao = (revogadoEm: Date | null) => ({
    id: 7, userId: 'x', concedidoPor: operadora.id, concedidoEm: new Date('2026-11-25T10:00:00Z'),
    revogadoPor: revogadoEm ? operadora.id : null, revogadoEm,
  });

  beforeEach(() => {
    jest.resetAllMocks();
    process.env.PILOTO_PROFISSIONAL_EQUIPE = operadora.id;
  });

  afterAll(() => {
    if (ambienteAnterior === undefined) delete process.env.PILOTO_PROFISSIONAL_EQUIPE;
    else process.env.PILOTO_PROFISSIONAL_EQUIPE = ambienteAnterior;
  });

  it('devolve a conta, o cadastro e o estado do piloto de cada pessoa', async () => {
    const semLiberacao = cadastro();
    const liberada = cadastro({ nome: 'Bia', user: { liberacoesPilotoProfissional: [liberacao(null)] } });
    const revogada = cadastro({ nome: 'Caio', user: { liberacoesPilotoProfissional: [liberacao(new Date('2026-12-01T10:00:00Z'))] } });
    prisma.cadastroProfissional.findMany.mockResolvedValueOnce([semLiberacao, liberada, revogada]);

    const lista = await controller.listarEquipe(operadora);

    expect(lista.proximoCursor).toBeUndefined();
    expect(lista.contas).toEqual([
      {
        userId: semLiberacao.userId, nome: 'Ana Lima', numeroRegistro: '012345-G/SP', conselhoRegional: 'CREF4/SP',
        estadoCadastro: 'APROVADO', acessoLiberado: false, ultimaLiberacao: null,
      },
      expect.objectContaining({
        userId: liberada.userId, nome: 'Bia', acessoLiberado: true,
        ultimaLiberacao: { concedidoPor: operadora.id, concedidoEm: '2026-11-25T10:00:00.000Z', revogadoPor: null, revogadoEm: null },
      }),
      expect.objectContaining({
        userId: revogada.userId, nome: 'Caio', acessoLiberado: false,
        ultimaLiberacao: expect.objectContaining({ revogadoEm: '2026-12-01T10:00:00.000Z' }),
      }),
    ]);
  });

  it('busca aprovados e quem ainda tem liberação ativa, em ordem estável', async () => {
    prisma.cadastroProfissional.findMany.mockResolvedValueOnce([]);
    await service.listarEquipe(operadora.id);

    expect(prisma.cadastroProfissional.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        OR: [
          { estado: 'APROVADO' },
          { estado: { not: 'ENCERRADO' }, user: { liberacoesPilotoProfissional: { some: { revogadoEm: null } } } },
        ],
      },
      orderBy: { id: 'asc' },
      take: 51,
    }));
  });

  it('conta com liberação ativa e cadastro de volta à revisão aparece para poder ser revogada', async () => {
    prisma.cadastroProfissional.findMany.mockResolvedValueOnce([
      cadastro({ estado: 'PENDENTE', user: { liberacoesPilotoProfissional: [liberacao(null)] } }),
    ]);
    const { contas } = await service.listarEquipe(operadora.id);
    expect(contas[0]).toMatchObject({ estadoCadastro: 'PENDENTE', acessoLiberado: true });
  });

  it('pagina: devolve 50 e o cursor do último; a página seguinte começa depois dele', async () => {
    const muitos = Array.from({ length: 51 }, () => cadastro());
    prisma.cadastroProfissional.findMany.mockResolvedValueOnce(muitos).mockResolvedValueOnce([]);

    const primeira = await service.listarEquipe(operadora.id);
    expect(primeira.contas).toHaveLength(50);
    expect(primeira.proximoCursor).toBe(muitos[49].id);

    await service.listarEquipe(operadora.id, primeira.proximoCursor);
    expect(prisma.cadastroProfissional.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: { gt: muitos[49].id } }),
    }));
  });

  it('administrador pelo papel da conta também lista', async () => {
    process.env.PILOTO_PROFISSIONAL_EQUIPE = '';
    papeis.ehAdministrador.mockResolvedValueOnce(true);
    prisma.cadastroProfissional.findMany.mockResolvedValueOnce([]);
    await expect(service.listarEquipe(randomUUID())).resolves.toEqual({ contas: [] });
  });

  it('quem não é da equipe recebe 403 e nada é consultado', async () => {
    papeis.ehAdministrador.mockResolvedValueOnce(false);
    await expect(service.listarEquipe(randomUUID())).rejects.toMatchObject({ status: 403 });
    expect(prisma.cadastroProfissional.findMany).not.toHaveBeenCalled();
  });
});
