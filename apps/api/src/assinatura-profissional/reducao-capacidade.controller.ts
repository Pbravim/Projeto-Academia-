import { Body, Controller, Get, Header, Put, UseGuards } from '@nestjs/common';
import { ApiBadRequestResponse, ApiBearerAuth, ApiOkResponse, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import { ErroAssinaturaProfissionalDto } from './assinatura-profissional.dto';
import { ConsultaReducaoCapacidadeDto, ErroEscolhaVinculosAtivosDto, EscolherVinculosAtivosDto } from './reducao-capacidade.dto';
import { ReducaoCapacidadeService } from './reducao-capacidade.service';

/** Resultado da redução de capacidade, capacidade futura e escolha prévia (#111). */
@ApiTags('assinatura-profissional')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ type: ErroAssinaturaProfissionalDto })
@UseGuards(JwtAuthGuard)
@Controller('assinatura-profissional/reducao')
export class ReducaoCapacidadeController {
  constructor(private readonly reducao: ReducaoCapacidadeService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: ConsultaReducaoCapacidadeDto })
  consultar(@CurrentUser() user: { id: string }) {
    return this.reducao.consultar(user.id);
  }

  /** Substitui a escolha prévia dos vínculos que continuam ativos na redução; lista vazia a desfaz. */
  @Put('escolha')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: ConsultaReducaoCapacidadeDto, description: 'A consulta já com a escolha gravada.' })
  @ApiBadRequestResponse({ type: ErroEscolhaVinculosAtivosDto, description: 'Corpo inválido ou escolha recusada; a recusa traz `code`.' })
  escolher(@CurrentUser() user: { id: string }, @Body() dto: EscolherVinculosAtivosDto) {
    return this.reducao.escolher(user.id, dto.vinculoIds);
  }
}
