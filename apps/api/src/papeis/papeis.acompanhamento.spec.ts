import type { CadastroProfissionalService } from '../cadastro-profissional/cadastro-profissional.service';
import { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import type { PrismaService } from '../prisma/prisma.service';

import { PapeisService } from './papeis.service';

const CONTA = '44444444-4444-4444-8444-444444444444';

interface Cenario {
  liberada: boolean;
  cadastro: { estado: string; aprovadoEm: Date | null } | null;
  papel?: string;
}

const aprovado = { estado: 'APROVADO', aprovadoEm: new Date('2026-11-01T00:00:00.000Z') };

/** O mesmo dado visto pelas duas consultas: a de `/auth/me` (findUnique) e a do piloto (findFirst). */
function prismaFalso({ liberada, cadastro, papel = 'usuario' }: Cenario) {
  return {
    user: {
      findUnique: jest.fn(async (_consulta: unknown) => ({
        id: CONTA, email: 'p@x.com', name: 'Paula', papel,
        cadastroProfissional: cadastro, liberacoesPilotoProfissional: liberada ? [{ id: 1 }] : [],
      })),
      findFirst: jest.fn(async (_consulta: unknown) => (liberada ? { cadastroProfissional: cadastro } : null)),
    },
  };
}

describe('GET /auth/me: acompanhar alunos', () => {
  it.each<[string, Cenario, boolean]>([
    ['liberação ativa e cadastro aprovado', { liberada: true, cadastro: aprovado }, true],
    ['aprovado antes e de volta à revisão', { liberada: true, cadastro: { ...aprovado, estado: 'PENDENTE' } }, true],
    ['sem liberação do piloto', { liberada: false, cadastro: aprovado }, false],
    ['cadastro recusado', { liberada: true, cadastro: { ...aprovado, estado: 'RECUSADO' } }, false],
    ['cadastro encerrado', { liberada: true, cadastro: { ...aprovado, estado: 'ENCERRADO' } }, false],
    ['cadastro nunca aprovado', { liberada: true, cadastro: { estado: 'PENDENTE', aprovadoEm: null } }, false],
    ['sem cadastro', { liberada: true, cadastro: null }, false],
    ['administrador que não é personal', { liberada: false, cadastro: null, papel: 'administrador' }, false],
  ])('%s', async (_nome, cenario, esperado) => {
    const prisma = prismaFalso(cenario) as unknown as PrismaService;

    const conta = await new PapeisService(prisma).contaAtual(CONTA);
    const piloto = await new PilotoProfissionalService(prisma, {} as CadastroProfissionalService).consultar(CONTA);

    expect(conta?.permissoes.acompanharAlunos ?? false).toBe(esperado);
    expect(piloto.acessoLiberado).toBe(esperado);
  });

  it('só a liberação ainda não revogada conta', async () => {
    const prisma = prismaFalso({ liberada: true, cadastro: aprovado });

    await new PapeisService(prisma as unknown as PrismaService).contaAtual(CONTA);

    expect(prisma.user.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.objectContaining({
        liberacoesPilotoProfissional: { where: { revogadoEm: null }, select: { id: true }, take: 1 },
      }),
    }));
  });
});
