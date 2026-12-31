import { createHash, randomUUID } from 'node:crypto';

import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService, type JwtSignOptions } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';

import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from '../users/users.service';

import { travarConta } from './conta-travada';

type ClienteDeTokens = Pick<PrismaService, 'refreshToken' | '$queryRaw'>;
interface DonoDosTokens { id: string; email: string; senhaAlteradaEm?: Date | null }

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async validateUser(email: string, password: string) {
    const user = await this.usersService.findByEmail(email, { comoDigitado: true });
    if (!user) return null;
    const isMatch = await bcrypt.compare(password, user.password);
    return isMatch ? user : null;
  }

  async register(email: string, password: string, name?: string) {
    const existing = await this.usersService.findByEmail(email);
    // Resposta genérica de propósito: um 409 "email already in use" confirma a
    // existência da conta para terceiros (enumeração). Combinado com o rate
    // limit do register, o custo de enumerar fica alto.
    if (existing) throw new BadRequestException('Nao foi possivel criar a conta com os dados informados.');
    const user = await this.usersService.create({ email, password, name });
    return this.emitirTokens(user);
  }

  /**
   * `hashConferido` é o hash com que `validateUser` comparou a senha: conferir leva tempo, e se ela mudou nesse
   * intervalo a sessão não pode nascer.
   */
  async login(userId: string, email: string, hashConferido?: string) {
    return this.prisma.$transaction(async (tx) => {
      const conta = await travarConta(tx, userId);
      if (!conta || (hashConferido !== undefined && conta.password !== hashConferido)) {
        throw new UnauthorizedException('Invalid credentials');
      }
      return this.emitirTokens({ ...conta, email }, tx);
    });
  }

  async refresh(refreshToken: string) {
    const tokenHash = createHash('sha256').update(refreshToken).digest('hex');
    const stored = await this.prisma.refreshToken.findUnique({
      where: { token: tokenHash },
      include: { user: true },
    });
    if (!stored || stored.expiresAt < new Date()) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
    // Apagar o antigo e criar o novo valem juntos: se a criação falhar, o token continua servindo.
    return this.emTransacao(async (cliente) => {
      // Só o Prisma falso de testes antigos não tem `$queryRaw` (ver `emTransacao`).
      const conta = typeof cliente.$queryRaw === 'function'
        ? await travarConta(cliente, stored.userId)
        : { ...stored.user, id: stored.userId };
      if (!conta) throw new UnauthorizedException('Invalid or expired refresh token');
      // O token é de uso único: de dois pedidos simultâneos com o mesmo token, só um o apaga.
      // O outro recebe 401, não 500.
      try {
        await cliente.refreshToken.delete({ where: { id: stored.id } });
      } catch (erro) {
        if ((erro as { code?: string }).code === 'P2025') throw new UnauthorizedException('Invalid or expired refresh token');
        throw erro;
      }
      return this.emitirTokens(conta, cliente);
    });
  }

  /**
   * ATENÇÃO: o ramo sem `$transaction` existe só por causa de testes antigos, cujo Prisma falso não tem o
   * método. Em produção o `PrismaService` sempre o tem (há teste disso); sem ele não há atomicidade.
   */
  private emTransacao<T>(trabalho: (cliente: ClienteDeTokens) => Promise<T>): Promise<T> {
    return this.prisma.$transaction ? this.prisma.$transaction(trabalho) : trabalho(this.prisma);
  }

  async emitirTokens({ id: userId, email, senhaAlteradaEm }: DonoDosTokens, cliente: ClienteDeTokens = this.prisma) {
    const secret = process.env.JWT_ACCESS_SECRET;
    if (!secret) throw new Error('JWT_ACCESS_SECRET not set');
    // `senhaEm` amarra o token à senha vigente (ver `JwtAuthGuard`); o `iat` só tem precisão de segundo.
    const payload = { sub: userId, email, ...(senhaAlteradaEm ? { senhaEm: senhaAlteradaEm.getTime() } : {}) };
    const accessToken = this.jwtService.sign(payload, {
      secret,
      // jsonwebtoken 9.0.3 (via @nestjs/jwt 12) estreitou `expiresIn` para o template
      // literal `StringValue` do `ms`; um `string` vindo de env não casa em compilação.
      expiresIn: (process.env.JWT_ACCESS_EXPIRES_IN ?? '15m') as JwtSignOptions['expiresIn'],
    });
    const rawRefresh = randomUUID();
    const tokenHash = createHash('sha256').update(rawRefresh).digest('hex');
    const expiresAt = new Date();
    const refreshDays = Number(process.env.JWT_REFRESH_EXPIRES_IN_DAYS);
    expiresAt.setDate(expiresAt.getDate() + (Number.isFinite(refreshDays) && refreshDays > 0 ? refreshDays : 30));
    await cliente.refreshToken.create({
      data: { token: tokenHash, userId, expiresAt },
    });
    return { accessToken, refreshToken: rawRefresh }; // return raw, store hash
  }
}
