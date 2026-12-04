import type { PapelNoVinculo } from '@academia/contracts';
import { Body, Controller, Get, Header, HttpCode, Param, ParseEnumPipe, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiConflictResponse, ApiForbiddenResponse, ApiNotFoundResponse, ApiOkResponse, ApiParam, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import { ConsultaConversaDto, EnviarMensagemDto, HistoricoConversaDto, MensagemAcompanhamentoDto, PaginaConversaDto, papeis } from './chat-acompanhamento.dto';
import { ChatAcompanhamentoService } from './chat-acompanhamento.service';

interface Conta { id: string }

@ApiTags('chat-acompanhamento')
@ApiBearerAuth()
@ApiUnauthorizedResponse()
@UseGuards(JwtAuthGuard)
@Controller('chat-acompanhamento')
export class ChatAcompanhamentoController {
  constructor(private readonly service: ChatAcompanhamentoService) {}

  @Get('historicos')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: [HistoricoConversaDto] })
  historicos(@CurrentUser() conta: Conta) {
    return this.service.historicos(conta.id);
  }

  @Get(':papel/:id')
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'papel', enum: papeis })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiOkResponse({ type: PaginaConversaDto })
  consultar(
    @CurrentUser() conta: Conta,
    @Param('papel', new ParseEnumPipe(papeis)) papel: PapelNoVinculo,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() pagina: ConsultaConversaDto,
  ) {
    return this.service.consultar(conta.id, papel, id, pagina.anterior);
  }

  @Post(':papel/:id')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'papel', enum: papeis })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiConflictResponse()
  @ApiOkResponse({ type: MensagemAcompanhamentoDto })
  enviar(
    @CurrentUser() conta: Conta,
    @Param('papel', new ParseEnumPipe(papeis)) papel: PapelNoVinculo,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() mensagem: EnviarMensagemDto,
  ) {
    return this.service.enviar(conta.id, papel, id, mensagem);
  }
}
