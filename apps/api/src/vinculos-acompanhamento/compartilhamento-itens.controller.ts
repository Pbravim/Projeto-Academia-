import type { TipoItemCompartilhavel } from '@academia/contracts';
import {
  Body, Controller, Delete, Get, Header, HttpCode, Param, ParseEnumPipe, ParseUUIDPipe, Put, Query, StreamableFile, UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiBadRequestResponse, ApiBearerAuth, ApiConflictResponse, ApiForbiddenResponse, ApiNotFoundResponse, ApiOkResponse,
  ApiParam, ApiProduces, ApiQuery, ApiServiceUnavailableResponse, ApiTags, ApiTooManyRequestsResponse, ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import { respostaSomenteLeitura } from '../assinatura-profissional/acompanhamento-somente-leitura';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { LIMITE_DOWNLOADS_FOTO_POR_MINUTO, SemaforoAnexosInterceptor, ThrottlePorContaGuard } from '../transferencias-binarias/limites-transferencia';

import {
  AvaliacaoCompartilhadaDto, ConcederItemDto, EstadoItemCompartilhadoDto, PaginaItensCompartilhadosDto,
  PaginaItensCompartilhaveisDto, tiposItem,
} from './compartilhamento-itens.dto';
import { CompartilhamentoItensService } from './compartilhamento-itens.service';
import { ErroCompartilhamentoDto } from './compartilhamento-sessoes.dto';

interface Conta { id: string }
const erro = { type: ErroCompartilhamentoDto };
const uuid = new ParseUUIDPipe();
const tipoPipe = new ParseEnumPipe(tiposItem);
const cursorDoc = { name: 'cursor', required: false, maxLength: 512, description: 'Cursor opaco devolvido pela página anterior.' };

@ApiTags('compartilhamento-itens')
@ApiBearerAuth()
@ApiUnauthorizedResponse(erro)
@ApiBadRequestResponse(erro)
@ApiNotFoundResponse(erro)
@UseGuards(JwtAuthGuard)
@Controller('vinculos-acompanhamento')
export class CompartilhamentoItensController {
  constructor(private readonly service: CompartilhamentoItensService) {}

  @Get('aluno/:id/compartilhamentos/itens')
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'id', format: 'uuid', description: 'Vínculo destinatário ativo do aluno.' })
  @ApiQuery(cursorDoc)
  @ApiOkResponse({ type: PaginaItensCompartilhaveisDto })
  listarOpcoes(@CurrentUser() conta: Conta, @Param('id', uuid) id: string, @Query('cursor') cursor?: string) {
    return this.service.listarOpcoes(conta.id, id, cursor);
  }

  @Put('aluno/:id/compartilhamentos/itens/:tipo/:itemId')
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'id', format: 'uuid', description: 'Vínculo destinatário ativo do aluno.' })
  @ApiParam({ name: 'tipo', enum: tiposItem })
  @ApiParam({ name: 'itemId', format: 'uuid' })
  @ApiOkResponse({ type: EstadoItemCompartilhadoDto })
  @ApiForbiddenResponse(respostaSomenteLeitura)
  @ApiConflictResponse({ ...erro, description: 'A revisão informada não é mais a revisão publicada atual.' })
  conceder(@CurrentUser() conta: Conta, @Param('id', uuid) id: string,
    @Param('tipo', tipoPipe) tipo: TipoItemCompartilhavel, @Param('itemId', uuid) itemId: string, @Body() body: ConcederItemDto) {
    return this.service.conceder(conta.id, id, tipo, itemId, body.revisao);
  }

  @Delete('aluno/:id/compartilhamentos/itens/:tipo/:itemId')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'id', format: 'uuid', description: 'Vínculo destinatário ativo do aluno.' })
  @ApiParam({ name: 'tipo', enum: tiposItem })
  @ApiParam({ name: 'itemId', format: 'uuid' })
  @ApiOkResponse({ type: EstadoItemCompartilhadoDto })
  revogar(@CurrentUser() conta: Conta, @Param('id', uuid) id: string,
    @Param('tipo', tipoPipe) tipo: TipoItemCompartilhavel, @Param('itemId', uuid) itemId: string) {
    return this.service.revogar(conta.id, id, tipo, itemId);
  }

  @Get('personal/:id/compartilhamentos/itens')
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiQuery(cursorDoc)
  @ApiOkResponse({ type: PaginaItensCompartilhadosDto })
  @ApiForbiddenResponse(erro)
  listarCompartilhados(@CurrentUser() conta: Conta, @Param('id', uuid) id: string, @Query('cursor') cursor?: string) {
    return this.service.listarCompartilhados(conta.id, id, cursor);
  }

  @Get('personal/:id/compartilhamentos/itens/avaliacoes/:avaliacaoId')
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiParam({ name: 'avaliacaoId', format: 'uuid' })
  @ApiOkResponse({ type: AvaliacaoCompartilhadaDto })
  @ApiForbiddenResponse(erro)
  lerAvaliacao(@CurrentUser() conta: Conta, @Param('id', uuid) id: string, @Param('avaliacaoId', uuid) avaliacaoId: string) {
    return this.service.lerAvaliacao(conta.id, id, avaliacaoId);
  }

  @Get('personal/:id/compartilhamentos/itens/fotos/:fotoId')
  @UseGuards(ThrottlePorContaGuard)
  @Throttle({ default: { limit: LIMITE_DOWNLOADS_FOTO_POR_MINUTO, ttl: 60_000 } })
  @UseInterceptors(SemaforoAnexosInterceptor)
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiParam({ name: 'fotoId', format: 'uuid' })
  @ApiProduces('image/jpeg', 'image/png')
  @ApiTooManyRequestsResponse({ description: 'Limite de downloads de foto por conta excedido, ou já há um arquivo em transferência nesta conta.' })
  @ApiServiceUnavailableResponse({ description: 'Limite de arquivos em transferência no servidor. Repita após Retry-After.' })
  @ApiOkResponse({ description: 'Somente o binário da foto concedida.', schema: { type: 'string', format: 'binary' } })
  @ApiForbiddenResponse(erro)
  async abrirFoto(@CurrentUser() conta: Conta, @Param('id', uuid) id: string, @Param('fotoId', uuid) fotoId: string) {
    const foto = await this.service.abrirFoto(conta.id, id, fotoId);
    return new StreamableFile(foto.conteudo, { type: foto.tipo, length: foto.tamanho });
  }
}
