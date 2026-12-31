import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import type { AuthTokensDto } from '@academia/contracts';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import type { Prisma, RedefinicaoSenha } from '@prisma/client';
import * as bcrypt from 'bcrypt';

import { PrismaService } from '../../prisma/prisma.service';
import { UsersService } from '../../users/users.service';
import { AuthService } from '../auth.service';
import { type ContaTravada, travarConta } from '../conta-travada';

import { SenhaMailer, VALIDADE_CODIGO_SENHA_MINUTOS } from './senha.mailer';

const ESPERA_REENVIO_MS = 60_000;
const HORA_MS = 60 * 60_000;
const MAXIMO_ENVIOS_POR_HORA = 5;

const hashDoCodigo = (codigo: string) => createHash('sha256').update(codigo.toLowerCase()).digest('hex');

function codigoVale(pedido: RedefinicaoSenha, codigo: string): boolean {
  return timingSafeEqual(Buffer.from(hashDoCodigo(codigo), 'hex'), Buffer.from(pedido.codigoHash, 'hex'));
}

const codigoInvalido = () => new BadRequestException({
  statusCode: 400, code: 'CODIGO_SENHA_INVALIDO', message: 'Código inválido ou expirado. Peça um novo código.',
});
// 400, e não 401: para os clientes, 401 numa rota autenticada quer dizer sessão vencida.
const senhaAtualIncorreta = () => new BadRequestException({
  statusCode: 400, code: 'SENHA_ATUAL_INCORRETA', message: 'A senha atual está incorreta.',
});

/** Recuperação e troca de senha. O código tem 96 bits: não há limite de tentativas, que só
 * serviria para um terceiro inutilizar o código de outra pessoa. */
@Injectable()
export class SenhaService {
  private readonly logger = new Logger(SenhaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly auth: AuthService,
    private readonly mailer: SenhaMailer,
  ) {}

  /**
   * Não espera nada que dependa de a conta existir: quem pede recebe a mesma resposta no mesmo tempo.
   * A falha fica só no log, sem o e-mail nem a mensagem do erro (que pode trazê-lo).
   */
  pedirCodigo(email: string): void {
    void this.enviarCodigo(email).catch((erro: unknown) => {
      this.logger.error(`Falha ao preparar o código de redefinição de senha (${erro instanceof Error ? erro.name : 'erro desconhecido'}).`);
    });
  }

  async redefinir(email: string, codigo: string, novaSenha: string): Promise<void> {
    // Antes de tudo e sempre: o custo do hash esconde se a conta e o código existem, e não segura a trava da conta.
    const hash = await this.users.gerarHashDaSenha(novaSenha);
    const trocou = await this.prisma.$transaction(async (tx) => {
      const conta = await this.travarPeloEmail(tx, email);
      if (!conta) return false;
      const pedido = await this.pedidoDaConta(tx, conta);
      if (!pedido || pedido.expiraEm <= new Date() || !codigoVale(pedido, codigo)) return false;
      await this.gravarSenha(tx, conta.id, hash);
      return true;
    });
    if (!trocou) throw codigoInvalido();
  }

  /** Encerra todas as sessões, inclusive a atual, e devolve tokens novos para quem pediu continuar conectado. */
  async trocar(userId: string, senhaAtual: string, novaSenha: string): Promise<AuthTokensDto> {
    const lida = await this.users.findById(userId);
    if (!lida || !(await bcrypt.compare(senhaAtual, lida.password))) throw senhaAtualIncorreta();
    const hash = await this.users.gerarHashDaSenha(novaSenha);
    return this.prisma.$transaction(async (tx) => {
      const conta = await travarConta(tx, userId);
      // A senha mudou entre a conferência e a trava: a que foi conferida já não é a atual.
      if (!conta || conta.password !== lida.password) throw senhaAtualIncorreta();
      const senhaAlteradaEm = await this.gravarSenha(tx, conta.id, hash);
      return this.auth.emitirTokens({ ...conta, senhaAlteradaEm }, tx);
    });
  }

  private async enviarCodigo(email: string): Promise<void> {
    const envio = await this.prisma.$transaction(async (tx) => {
      const conta = await this.travarPeloEmail(tx, email);
      if (!conta) return null;
      const anterior = await this.pedidoDaConta(tx, conta);
      const agora = new Date();
      if (anterior && anterior.criadoEm.getTime() + ESPERA_REENVIO_MS > agora.getTime()) return null;
      const envios = (anterior?.envios ?? []).filter((instante) => instante.getTime() > agora.getTime() - HORA_MS);
      if (envios.length >= MAXIMO_ENVIOS_POR_HORA) return null;

      const codigo = randomBytes(12).toString('hex');
      const dados = {
        email: conta.email, codigoHash: hashDoCodigo(codigo), criadoEm: agora,
        expiraEm: new Date(agora.getTime() + VALIDADE_CODIGO_SENHA_MINUTOS * 60_000), envios: [...envios, agora],
      };
      await tx.redefinicaoSenha.upsert({ where: { userId: conta.id }, create: { userId: conta.id, ...dados }, update: dados });
      return { para: conta.email, codigo };
    });
    if (envio && !(await this.mailer.enviar(envio.para, envio.codigo))) {
      this.logger.warn('O provedor de e-mail não aceitou o código de redefinição de senha.');
    }
  }

  /** O endereço exato ganha; sem ele, vale o que só difere nas maiúsculas, se for um só. A trava é sempre pelo id. */
  private async travarPeloEmail(tx: Prisma.TransactionClient, email: string): Promise<ContaTravada | null> {
    const contas = await tx.$queryRaw<{ id: string; email: string }[]>`
      SELECT id, email FROM users WHERE lower(email) = lower(${email}) ORDER BY email = ${email} DESC LIMIT 2`;
    const achada = contas.find((conta) => conta.email === email) ?? (contas.length === 1 ? contas[0] : undefined);
    return achada ? travarConta(tx, achada.id) : null;
  }

  /** O código foi para o endereço da época: se o e-mail da conta mudou, ele não vale. */
  private async pedidoDaConta(tx: Prisma.TransactionClient, conta: ContaTravada): Promise<RedefinicaoSenha | null> {
    const pedido = await tx.redefinicaoSenha.findUnique({ where: { userId: conta.id } });
    return pedido?.email === conta.email ? pedido : null;
  }

  /** Senha nova, nenhuma sessão, nenhum código pendente e nenhum aparelho recebendo avisos: valem juntos. Devolve o instante da mudança. */
  private async gravarSenha(tx: Prisma.TransactionClient, userId: string, hash: string): Promise<Date> {
    const senhaAlteradaEm = new Date();
    await tx.user.update({ where: { id: userId }, data: { password: hash, senhaAlteradaEm } });
    await tx.refreshToken.deleteMany({ where: { userId } });
    await tx.redefinicaoSenha.deleteMany({ where: { userId } });
    await tx.pushDispositivo.deleteMany({ where: { contaId: userId } });
    return senhaAlteradaEm;
  }
}
