import { ForbiddenException, NotFoundException } from '@nestjs/common';

import { CadastroProfissionalService } from '../cadastro-profissional/cadastro-profissional.service';
import { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import type { PrismaService } from '../prisma/prisma.service';

import { ContaAtualController } from './conta-atual.controller';
import { estaNaLista, PapeisService } from './papeis.service';

const ADMIN = '11111111-1111-4111-8111-111111111111';
const COMUM = '22222222-2222-4222-8222-222222222222';
const LISTADO = '33333333-3333-4333-8333-333333333333';

function prismaFalso() {
  const contas: Record<string, { id: string; email: string; name: string | null; papel: string }> = {
    [ADMIN]: { id: ADMIN, email: 'admin@x.com', name: 'Ana', papel: 'administrador' },
    [COMUM]: { id: COMUM, email: 'comum@x.com', name: null, papel: 'usuario' },
    [LISTADO]: { id: LISTADO, email: 'listado@x.com', name: 'Leo', papel: 'usuario' },
  };
  return {
    user: { findUnique: jest.fn(async ({ where }: { where: { id: string } }) => contas[where.id] ?? null) },
    cadastroProfissional: { findMany: jest.fn(async () => []) },
    cipCadastroProfissional: {
      findFirst: jest.fn(async (_consulta: { where: { cadastro: Record<string, unknown> } }) => ({ tipo: 'image/png', conteudo: Buffer.from('x') })),
    },
    $transaction: jest.fn(async () => [null]),
  };
}

describe('Papel de administrador', () => {
  const ambiente = { ...process.env };
  let prisma: ReturnType<typeof prismaFalso>;
  let papeis: PapeisService;

  beforeEach(() => {
    delete process.env.CADASTRO_PROFISSIONAL_REVISORES;
    delete process.env.PILOTO_PROFISSIONAL_EQUIPE;
    prisma = prismaFalso();
    papeis = new PapeisService(prisma as unknown as PrismaService);
  });
  afterAll(() => { process.env = ambiente; });

  it('estaNaLista ignora espaços e lista ausente', () => {
    expect(estaNaLista(` ${LISTADO} , outro `, LISTADO)).toBe(true);
    expect(estaNaLista(undefined, LISTADO)).toBe(false);
  });

  it('o papel vem da conta; conta inexistente é usuário comum', async () => {
    await expect(papeis.papelDe(ADMIN)).resolves.toBe('administrador');
    await expect(papeis.papelDe(COMUM)).resolves.toBe('usuario');
    await expect(papeis.ehAdministrador('nao-existe')).resolves.toBe(false);
  });

  describe('GET /auth/me', () => {
    it('administrador tem as duas permissões', async () => {
      await expect(new ContaAtualController(papeis).eu({ id: ADMIN })).resolves.toEqual({
        id: ADMIN, email: 'admin@x.com', name: 'Ana', papel: 'administrador',
        permissoes: { revisarCadastros: true, administrarPiloto: true },
      });
    });

    it('conta comum não tem permissão; a lista antiga dá a permissão correspondente', async () => {
      process.env.CADASTRO_PROFISSIONAL_REVISORES = LISTADO;
      await expect(papeis.contaAtual(COMUM)).resolves.toMatchObject({
        papel: 'usuario', permissoes: { revisarCadastros: false, administrarPiloto: false },
      });
      await expect(papeis.contaAtual(LISTADO)).resolves.toMatchObject({
        papel: 'usuario', permissoes: { revisarCadastros: true, administrarPiloto: false },
      });
    });

    it('conta apagada responde 404', async () => {
      await expect(new ContaAtualController(papeis).eu({ id: 'sumiu' })).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('revisão de cadastros', () => {
    const servico = () => new CadastroProfissionalService(prisma as unknown as PrismaService, papeis);

    it('administrador revisa sem estar na lista', async () => {
      await expect(servico().listarPendentes(ADMIN)).resolves.toEqual([]);
    });

    it('conta comum é recusada', async () => {
      await expect(servico().listarPendentes(COMUM)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('a lista antiga continua valendo, sem consultar o banco', async () => {
      process.env.CADASTRO_PROFISSIONAL_REVISORES = LISTADO;
      await expect(servico().listarPendentes(LISTADO)).resolves.toEqual([]);
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });

    it('administrador abre a CIP de outra conta; conta comum só a própria', async () => {
      await servico().abrirCip(ADMIN, 'cad-1');
      expect(prisma.cipCadastroProfissional.findFirst.mock.calls[0][0].where.cadastro).not.toHaveProperty('userId');
      await servico().abrirCip(COMUM, 'cad-1');
      expect(prisma.cipCadastroProfissional.findFirst.mock.calls[1][0].where.cadastro).toMatchObject({ userId: COMUM });
    });

    it('sem o serviço de papéis vale só a lista', async () => {
      const antigo = new CadastroProfissionalService(prisma as unknown as PrismaService);
      await expect(antigo.listarPendentes(ADMIN)).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('piloto profissional', () => {
    const servico = () => new PilotoProfissionalService(prisma as unknown as PrismaService, {} as CadastroProfissionalService, papeis);

    it('administrador passa da checagem de equipe; conta comum é recusada', async () => {
      await expect(servico().consultarEquipe(ADMIN, COMUM)).rejects.toBeInstanceOf(NotFoundException);
      await expect(servico().consultarEquipe(COMUM, ADMIN)).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('a lista antiga continua valendo', async () => {
      process.env.PILOTO_PROFISSIONAL_EQUIPE = ` ${LISTADO} `;
      await expect(servico().consultarEquipe(LISTADO, COMUM)).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
