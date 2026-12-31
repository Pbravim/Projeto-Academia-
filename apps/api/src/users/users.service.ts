import { Injectable } from '@nestjs/common';
import * as bcrypt from 'bcrypt';

import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async findById(id: string) {
    return this.prisma.user.findUnique({ where: { id } });
  }

  async findByEmail(email: string) {
    return this.prisma.user.findUnique({ where: { email } });
  }

  /** O único lugar que decide como a senha é guardada: cadastro, redefinição e troca passam por aqui. */
  gerarHashDaSenha(senha: string): Promise<string> {
    return bcrypt.hash(senha, 12);
  }

  async create(data: { email: string; password: string; name?: string }) {
    const hashedPassword = await this.gerarHashDaSenha(data.password);
    return this.prisma.user.create({
      data: { ...data, password: hashedPassword },
    });
  }
}
