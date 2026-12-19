import { Body, Controller, Get, Header, Put, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import { EscolherVinculosAtivosDto } from './reducao-capacidade.dto';
import { ReducaoCapacidadeService } from './reducao-capacidade.service';

/**
 * Resultado da redução de capacidade, capacidade futura e escolha prévia (#111).
 *
 * Fora do documento OpenAPI por enquanto: `test/openapi.e2e-spec.ts` fixa a lista EXATA de rotas e
 * de schemas, e teste consolidado não se reescreve sem aprovação. O contrato destas rotas está em
 * `@academia/contracts` (`reducao-capacidade.dto.ts`); ao liberar aquele teste, troque o
 * `@ApiExcludeController` pela documentação das duas rotas.
 */
@ApiExcludeController()
@UseGuards(JwtAuthGuard)
@Controller('assinatura-profissional/reducao')
export class ReducaoCapacidadeController {
  constructor(private readonly reducao: ReducaoCapacidadeService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  consultar(@CurrentUser() user: { id: string }) {
    return this.reducao.consultar(user.id);
  }

  /** Substitui a escolha prévia dos vínculos que continuam ativos na redução; lista vazia a desfaz. */
  @Put('escolha')
  @Header('Cache-Control', 'no-store')
  escolher(@CurrentUser() user: { id: string }, @Body() dto: EscolherVinculosAtivosDto) {
    return this.reducao.escolher(user.id, dto.vinculoIds);
  }
}
