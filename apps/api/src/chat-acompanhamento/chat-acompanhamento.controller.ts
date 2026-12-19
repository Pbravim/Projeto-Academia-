import type { PapelNoVinculo } from '@academia/contracts';
import {
  Body, Controller, Delete, Get, Header, HttpCode, Param, ParseEnumPipe, ParseUUIDPipe, Post, Put, Query, StreamableFile,
  UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBadRequestResponse, ApiBearerAuth, ApiBody, ApiConflictResponse, ApiConsumes, ApiForbiddenResponse, ApiNotFoundResponse,
  ApiOkResponse, ApiParam, ApiPayloadTooLargeResponse, ApiProduces, ApiServiceUnavailableResponse, ApiTags, ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import { respostaSuspensaoAssinatura } from '../assinatura-profissional/assinatura-profissional.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import { type ArquivoRecebido, LIMITE_ANEXO_CHAT_BYTES } from './anexo-mensagem';
import { ConsultaConversaDto, EnviarAnexoDto, EnviarMensagemDto, HistoricoConversaDto, MensagemAcompanhamentoDto, PaginaConversaDto, papeis, RegistrarDispositivoPushDto } from './chat-acompanhamento.dto';
import { ChatAcompanhamentoService } from './chat-acompanhamento.service';
import {
  LIMITE_DOWNLOADS_ANEXO_POR_MINUTO, LIMITE_ENVIOS_ANEXO_POR_MINUTO, SemaforoAnexosInterceptor, ThrottlePorContaGuard,
} from './limites-anexo';
import { PushNotificacoesService } from './push-notificacoes.service';

interface Conta { id: string }

// Multer em memória com teto exato: um byte acima responde 413 antes de chegar ao serviço.
const limitesMultipart = { files: 1, fields: 1, fieldSize: 64, headerPairs: 20, fileSize: LIMITE_ANEXO_CHAT_BYTES };

@ApiTags('chat-acompanhamento')
@ApiBearerAuth()
@ApiUnauthorizedResponse()
@UseGuards(JwtAuthGuard)
@Controller('chat-acompanhamento')
export class ChatAcompanhamentoController {
  constructor(private readonly service: ChatAcompanhamentoService, private readonly push: PushNotificacoesService) {}

  @Put('dispositivos/:instalacaoId')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'instalacaoId', format: 'uuid' })
  registrarDispositivo(@CurrentUser() conta: Conta, @Param('instalacaoId', ParseUUIDPipe) instalacaoId: string, @Body() dados: RegistrarDispositivoPushDto) {
    return this.push.registrar(conta.id, instalacaoId, dados.token);
  }

  @Delete('dispositivos/:instalacaoId')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'instalacaoId', format: 'uuid' })
  revogarDispositivo(@CurrentUser() conta: Conta, @Param('instalacaoId', ParseUUIDPipe) instalacaoId: string) {
    return this.push.revogar(conta.id, instalacaoId);
  }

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
  @ApiForbiddenResponse(respostaSuspensaoAssinatura)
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

  @Delete(':papel/:id/mensagens/:mensagemId')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'papel', enum: papeis })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiParam({ name: 'mensagemId', format: 'uuid' })
  @ApiForbiddenResponse(respostaSuspensaoAssinatura)
  @ApiNotFoundResponse()
  @ApiConflictResponse()
  @ApiOkResponse({ type: MensagemAcompanhamentoDto })
  remover(
    @CurrentUser() conta: Conta,
    @Param('papel', new ParseEnumPipe(papeis)) papel: PapelNoVinculo,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('mensagemId', ParseUUIDPipe) mensagemId: string,
  ) {
    return this.service.remover(conta.id, papel, id, mensagemId);
  }

  @Post(':papel/:id/anexos')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(ThrottlePorContaGuard)
  @Throttle({ default: { limit: LIMITE_ENVIOS_ANEXO_POR_MINUTO, ttl: 60_000 } })
  // O semáforo vem antes do multer: pedido recusado não chega a bufferizar o arquivo.
  @UseInterceptors(SemaforoAnexosInterceptor, FileInterceptor('arquivo', { limits: limitesMultipart }))
  @ApiParam({ name: 'papel', enum: papeis })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['tentativaId', 'arquivo'], properties: {
    tentativaId: { type: 'string', format: 'uuid' },
    arquivo: { type: 'string', format: 'binary', description: 'Foto JPEG/PNG ou PDF de até 20.000.000 bytes.' },
  } } })
  @ApiBadRequestResponse()
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiConflictResponse()
  @ApiPayloadTooLargeResponse()
  @ApiTooManyRequestsResponse({ description: 'Limite de envios de anexo por conta excedido, ou já há um anexo em transferência nesta conta.' })
  @ApiServiceUnavailableResponse({ description: 'Limite de anexos em transferência no servidor. Repita após Retry-After.' })
  @ApiOkResponse({ type: MensagemAcompanhamentoDto })
  enviarAnexo(
    @CurrentUser() conta: Conta,
    @Param('papel', new ParseEnumPipe(papeis)) papel: PapelNoVinculo,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dados: EnviarAnexoDto,
    @UploadedFile() arquivo?: ArquivoRecebido,
  ) {
    return this.service.enviarAnexo(conta.id, papel, id, dados.tentativaId, arquivo);
  }

  @Get(':papel/:id/mensagens/:mensagemId/anexo')
  @UseGuards(ThrottlePorContaGuard)
  @Throttle({ default: { limit: LIMITE_DOWNLOADS_ANEXO_POR_MINUTO, ttl: 60_000 } })
  @UseInterceptors(SemaforoAnexosInterceptor)
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiParam({ name: 'papel', enum: papeis })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiParam({ name: 'mensagemId', format: 'uuid' })
  @ApiForbiddenResponse()
  @ApiNotFoundResponse()
  @ApiTooManyRequestsResponse({ description: 'Limite de downloads de anexo por conta excedido, ou já há um anexo em transferência nesta conta.' })
  @ApiServiceUnavailableResponse({ description: 'Limite de anexos em transferência no servidor. Repita após Retry-After.' })
  @ApiProduces('image/jpeg', 'image/png', 'application/pdf')
  @ApiOkResponse({ description: 'Conteúdo binário privado.', schema: { type: 'string', format: 'binary' } })
  async abrirAnexo(
    @CurrentUser() conta: Conta,
    @Param('papel', new ParseEnumPipe(papeis)) papel: PapelNoVinculo,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('mensagemId', ParseUUIDPipe) mensagemId: string,
  ) {
    const anexo = await this.service.abrirAnexo(conta.id, papel, id, mensagemId);
    const pdf = anexo.tipo === 'application/pdf';
    return new StreamableFile(anexo.conteudo, {
      type: anexo.tipo,
      length: anexo.tamanho,
      disposition: pdf ? 'attachment; filename="anexo.pdf"' : 'inline',
    });
  }
}
