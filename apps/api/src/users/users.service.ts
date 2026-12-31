import { Injectable } from '@nestjs/common';
import * as bcrypt from 'bcrypt';

import { PrismaService } from '../prisma/prisma.service';

import { idPeloEmail } from './id-pelo-email';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async findById(id: string) {
    return this.prisma.user.findUnique({ where: { id } });
  }

  /** Com `comoDigitado`, a busca é a de quem entra ou recupera a senha (ver `idPeloEmail`). */
  async findByEmail(email: string, { comoDigitado = false } = {}) {
    if (comoDigitado) {
      const id = await idPeloEmail(this.prisma, email);
      return id ? this.findById(id) : null;
    }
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
