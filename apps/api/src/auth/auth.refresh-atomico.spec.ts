import type { JwtService } from '@nestjs/jwt';

import { PrismaService } from '../prisma/prisma.service';
import type { UsersService } from '../users/users.service';

import { AuthService } from './auth.service';

/** Prisma falso com transação: o que foi apagado ou criado só vale se a transação terminar. */
function montar() {
  const tokens = new Set(['rt1']);
  const cliente = (guardados: Set<string>) => ({
    findUnique: jest.fn().mockResolvedValue({ id: 'rt1', userId: 'u1', expiresAt: new Date(Date.now() + 60_000), user: { email: 'a@b.c' } }),
    delete: jest.fn(async () => { guardados.delete('rt1'); }),
    create: jest.fn(async () => { guardados.add('novo'); }),
  });
  const naTransacao = cliente(tokens);
  const prisma = {
    refreshToken: cliente(tokens),
    $transaction: jest.fn(async (trabalho: (tx: unknown) => Promise<unknown>) => {
      const rascunho = new Set(tokens);
      naTransacao.delete.mockImplementation(async () => { rascunho.delete('rt1'); });
      const resultado = await trabalho({ refreshToken: naTransacao });
      tokens.clear();
      rascunho.forEach((token) => tokens.add(token));
      return resultado;
    }),
  };
  const jwt = { sign: jest.fn().mockReturnValue('acesso') };
  const service = new AuthService({} as UsersService, jwt as unknown as JwtService, prisma as unknown as PrismaService);
  return { prisma, naTransacao, tokens, service };
}

describe('AuthService.refresh troca o token numa transação', () => {
  const anterior = process.env.JWT_ACCESS_SECRET;
  beforeAll(() => { process.env.JWT_ACCESS_SECRET = 'segredo-de-teste'; });
  afterAll(() => { process.env.JWT_ACCESS_SECRET = anterior; });

  it('o PrismaService de verdade tem $transaction: o ramo sem ela é só de teste', () => {
    expect(typeof new PrismaService().$transaction).toBe('function');
  });

  it('apaga o antigo e cria o novo pelo cliente da transação', async () => {
    const { prisma, naTransacao, service } = montar();
    await service.refresh('token');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(naTransacao.delete).toHaveBeenCalledWith({ where: { id: 'rt1' } });
    expect(naTransacao.create).toHaveBeenCalledTimes(1);
    expect(prisma.refreshToken.delete).not.toHaveBeenCalled();
    expect(prisma.refreshToken.create).not.toHaveBeenCalled();
  });

  it('se a criação do novo falhar, o antigo continua valendo', async () => {
    const { naTransacao, tokens, service } = montar();
    naTransacao.create.mockRejectedValue(new Error('sem conexão'));
    await expect(service.refresh('token')).rejects.toThrow('sem conexão');
    expect([...tokens]).toEqual(['rt1']);
  });
});
