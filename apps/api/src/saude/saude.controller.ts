import { Controller, Get, Header, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';

import { PrismaService } from '../prisma/prisma.service';

/** Quanto a verificação espera pelo banco: menos que o tempo limite usual de um balanceador. */
export const PRAZO_BANCO_MS = 3_000;

/**
 * Sondas do provedor de hospedagem: sem autenticação e sem ThrottlerGuard (ele não é global).
 * Fora do OpenAPI porque `test/openapi.e2e-spec.ts` fixa a lista exata de rotas.
 */
@ApiExcludeController()
@Controller('saude')
export class SaudeController {
  private readonly logger = new Logger(SaudeController.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Viva: o processo responde. Não consulta o banco, para uma queda dele não reiniciar a API. */
  @Get()
  @Header('Cache-Control', 'no-store')
  viva() {
    return { status: 'ok' };
  }

  /** Pronta: a API consegue falar com o banco. */
  @Get('pronta')
  @Header('Cache-Control', 'no-store')
  async pronta() {
    let prazo: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.prisma.$queryRaw`SELECT 1`,
        new Promise((_, recusar) => { prazo = setTimeout(() => recusar(new Error('tempo esgotado')), PRAZO_BANCO_MS); }),
      ]);
      return { status: 'ok' };
    } catch (erro) {
      this.logger.error(`Banco indisponível: ${(erro as Error).message}`);
      throw new ServiceUnavailableException('Banco de dados indisponível.');
    } finally {
      clearTimeout(prazo);
    }
  }
}
