import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse, ApiBearerAuth, ApiConflictResponse, ApiForbiddenResponse, ApiNotFoundResponse,
  ApiOkResponse, ApiParam, ApiTags, ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import {
  AtualizarPlanoPrescritoDto, ConsultarPlanosPublicadosDto, PlanoPrescritoRecebidoDto, PublicarPlanoPrescritoDto,
} from './planos-prescritos.dto';
import { PlanosPrescritosService } from './planos-prescritos.service';
import { erroPrescricaoSchema } from './prescricoes.dto';

const erro = { schema: erroPrescricaoSchema };

@ApiTags('planos prescritos')
@ApiBearerAuth()
@ApiUnauthorizedResponse(erro)
@UseGuards(JwtAuthGuard)
@Controller('prescricoes/planos')
export class PlanosPrescritosController {
  constructor(private readonly planos: PlanosPrescritosService) {}

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: PlanoPrescritoRecebidoDto })
  @ApiBadRequestResponse(erro)
  @ApiForbiddenResponse(erro)
  @ApiNotFoundResponse(erro)
  @ApiConflictResponse(erro)
  publicar(@CurrentUser() conta: { id: string }, @Body() dados: PublicarPlanoPrescritoDto) {
    return this.planos.publicar(conta.id, dados);
  }

  @Get('recebidos')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: [PlanoPrescritoRecebidoDto] })
  recebidos(@CurrentUser() conta: { id: string }) {
    return this.planos.recebidos(conta.id);
  }

  @Get('publicados')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: [PlanoPrescritoRecebidoDto] })
  @ApiBadRequestResponse(erro)
  @ApiForbiddenResponse(erro)
  @ApiNotFoundResponse(erro)
  publicados(@CurrentUser() conta: { id: string }, @Query() consulta: ConsultarPlanosPublicadosDto) {
    return this.planos.publicados(conta.id, consulta.vinculoId);
  }

  // POST, como a versão nova de uma ficha: o cliente do app só fala GET e POST.
  @Post(':id/versoes')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiOkResponse({ type: PlanoPrescritoRecebidoDto })
  @ApiBadRequestResponse(erro)
  @ApiForbiddenResponse(erro)
  @ApiNotFoundResponse(erro)
  @ApiConflictResponse(erro)
  atualizar(@CurrentUser() conta: { id: string }, @Param('id', ParseUUIDPipe) id: string, @Body() dados: AtualizarPlanoPrescritoDto) {
    return this.planos.atualizar(conta.id, id, dados);
  }
}
