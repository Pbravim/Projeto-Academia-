import { UnauthorizedException } from '@nestjs/common';
import type { JwtService } from '@nestjs/jwt';

import type { PrismaService } from '../prisma/prisma.service';
import type { UsersService } from '../users/users.service';

import { AuthService } from './auth.service';

function montar() {
  const prisma = {
    refreshToken: {
      findUnique: jest.fn().mockResolvedValue({ id: 'rt1', userId: 'u1', expiresAt: new Date(Date.now() + 60_000), user: { email: 'a@b.c' } }),
      delete: jest.fn(), create: jest.fn(),
    },
  };
  const jwt = { sign: jest.fn().mockReturnValue('acesso') };
  const service = new AuthService({} as UsersService, jwt as unknown as JwtService, prisma as unknown as PrismaService);
  return { prisma, service };
}

describe('AuthService.refresh com o mesmo token em dois pedidos', () => {
  const anterior = process.env.JWT_ACCESS_SECRET;
  beforeAll(() => { process.env.JWT_ACCESS_SECRET = 'segredo-de-teste'; });
  afterAll(() => { process.env.JWT_ACCESS_SECRET = anterior; });

  it('quem perde a corrida (o token já foi apagado) recebe 401 e não ganha tokens novos', async () => {
    const { prisma, service } = montar();
    prisma.refreshToken.delete.mockRejectedValue(Object.assign(new Error('Record to delete does not exist.'), { code: 'P2025' }));
    await expect(service.refresh('token')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.refreshToken.create).not.toHaveBeenCalled();
  });

  it('outra falha do banco não vira 401', async () => {
    const { prisma, service } = montar();
    prisma.refreshToken.delete.mockRejectedValue(Object.assign(new Error('conexão'), { code: 'P1001' }));
    await expect(service.refresh('token')).rejects.toThrow('conexão');
    expect(prisma.refreshToken.create).not.toHaveBeenCalled();
  });
});
