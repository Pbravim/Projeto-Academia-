import { Controller, Get, Header, HttpCode, Post, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth, ApiOkResponse, ApiServiceUnavailableResponse, ApiTags, ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import { ConsultaAssinaturaProfissionalDto, ErroAssinaturaProfissionalDto } from './assinatura-profissional.dto';
import { AssinaturaProfissionalService } from './assinatura-profissional.service';

@ApiTags('assinatura-profissional')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ type: ErroAssinaturaProfissionalDto })
@UseGuards(JwtAuthGuard)
@Controller('assinatura-profissional')
export class AssinaturaProfissionalController {
  constructor(private readonly assinatura: AssinaturaProfissionalService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: ConsultaAssinaturaProfissionalDto })
  consultar(@CurrentUser() user: { id: string }) {
    return this.assinatura.consultar(user.id);
  }

  /** Reconsulta o provedor de cobrança e reaplica o acesso já adquirido pela conta. */
  @Post('restauracao')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: ConsultaAssinaturaProfissionalDto })
  @ApiServiceUnavailableResponse({ type: ErroAssinaturaProfissionalDto, description: 'O provedor de cobrança não respondeu.' })
  restaurar(@CurrentUser() user: { id: string }) {
    return this.assinatura.restaurar(user.id);
  }
}
