import type { PapelNoVinculo } from '@academia/contracts';
import {
  Body, Controller, Get, Header, HttpCode, Param, ParseEnumPipe, ParseUUIDPipe, Post, Put, UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse, ApiBearerAuth, ApiConflictResponse, ApiForbiddenResponse, ApiNotFoundResponse,
  ApiOkResponse, ApiParam, ApiTags, ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import { AvaliacaoDto, erroAvaliacaoSchema, SalvarAvaliacaoDto } from './avaliacoes.dto';
import { AvaliacoesService } from './avaliacoes.service';

const erro = { schema: erroAvaliacaoSchema };
const papeis = { aluno: 'aluno', personal: 'personal' } as const;
const uuid = new ParseUUIDPipe();
interface Conta { id: string }

@ApiTags('avaliacoes')
@ApiBearerAuth()
@ApiUnauthorizedResponse(erro)
@ApiBadRequestResponse(erro)
@ApiForbiddenResponse(erro)
@ApiNotFoundResponse(erro)
@UseGuards(JwtAuthGuard)
@Controller('avaliacoes/vinculos/:vinculoId')
export class AvaliacoesController {
  constructor(private readonly avaliacoes: AvaliacoesService) {}

  @Get('consulta/:papel')
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'vinculoId', format: 'uuid' })
  @ApiParam({ name: 'papel', enum: papeis })
  @ApiOkResponse({ type: [AvaliacaoDto] })
  listar(
    @CurrentUser() conta: Conta,
    @Param('vinculoId', uuid) vinculoId: string,
    @Param('papel', new ParseEnumPipe(papeis)) papel: PapelNoVinculo,
  ) {
    return this.avaliacoes.listar(conta.id, vinculoId, papel);
  }

  @Put(':id')
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'vinculoId', format: 'uuid' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: AvaliacaoDto })
  @ApiConflictResponse(erro)
  salvar(
    @CurrentUser() conta: Conta,
    @Param('vinculoId', uuid) vinculoId: string,
    @Param('id', uuid) id: string,
    @Body() dados: SalvarAvaliacaoDto,
  ) {
    return this.avaliacoes.salvar(conta.id, vinculoId, id, dados);
  }

  @Post(':id/publicar')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'vinculoId', format: 'uuid' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: AvaliacaoDto })
  publicar(@CurrentUser() conta: Conta, @Param('vinculoId', uuid) vinculoId: string, @Param('id', uuid) id: string) {
    return this.avaliacoes.publicar(conta.id, vinculoId, id);
  }
}
