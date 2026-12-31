import type { PapelNoVinculo } from '@academia/contracts';
import {
  Body, Controller, Get, Header, HttpCode, Param, ParseEnumPipe, ParseIntPipe, ParseUUIDPipe, Post, Put, Query, StreamableFile,
  UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBadRequestResponse, ApiBearerAuth, ApiBody, ApiConflictResponse, ApiConsumes, ApiForbiddenResponse,
  ApiNotFoundResponse, ApiOkResponse, ApiParam, ApiProduces, ApiQuery, ApiResponse, ApiServiceUnavailableResponse, ApiTags,
  ApiTooManyRequestsResponse, ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import { DESCRICAO_SUSPENSAO_ASSINATURA } from '../assinatura-profissional/assinatura-profissional.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import {
  LIMITE_DOWNLOADS_FOTO_POR_MINUTO, LIMITE_ENVIOS_FOTO_POR_MINUTO, SemaforoAnexosInterceptor, ThrottlePorContaGuard,
} from '../transferencias-binarias/limites-transferencia';

import {
  AvaliacaoDto, CorrigirAvaliacaoDto, erroAvaliacaoSchema, FotoAvaliacaoRecebidaDto, MarcarAvaliacaoVistaDto,
  RevisaoAvaliacaoDto, SalvarAvaliacaoDto,
} from './avaliacoes.dto';
import { AvaliacoesService, LIMITE_FOTO_AVALIACAO } from './avaliacoes.service';
import { POSES_FOTO_AVALIACAO } from './composicao-avaliacao';

const erro = { schema: erroAvaliacaoSchema };
const papeis = { aluno: 'aluno', personal: 'personal' } as const;
const uuid = new ParseUUIDPipe();
interface Conta { id: string }

@ApiTags('avaliacoes')
@ApiBearerAuth()
@ApiUnauthorizedResponse(erro)
@ApiBadRequestResponse(erro)
@ApiForbiddenResponse({ ...erro, description: DESCRICAO_SUSPENSAO_ASSINATURA })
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

  @Get('consulta/:papel/:id/historico')
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'vinculoId', format: 'uuid' })
  @ApiParam({ name: 'papel', enum: papeis })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: [RevisaoAvaliacaoDto] })
  historico(@CurrentUser() conta: Conta, @Param('vinculoId', uuid) vinculoId: string,
    @Param('papel', new ParseEnumPipe(papeis)) papel: PapelNoVinculo, @Param('id', uuid) id: string) {
    return this.avaliacoes.historico(conta.id, vinculoId, id, papel);
  }

  @Post(':id/vista')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'vinculoId', format: 'uuid' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ schema: { type: 'object', required: ['revisao'], properties: { revisao: { type: 'integer', minimum: 1 } } } })
  @ApiConflictResponse(erro)
  marcarVista(@CurrentUser() conta: Conta, @Param('vinculoId', uuid) vinculoId: string, @Param('id', uuid) id: string,
    @Body() dados: MarcarAvaliacaoVistaDto) {
    return this.avaliacoes.marcarVista(conta.id, vinculoId, id, dados.revisao);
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

  @Post(':id/corrigir')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'vinculoId', format: 'uuid' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: AvaliacaoDto })
  @ApiConflictResponse(erro)
  @ApiNotFoundResponse(erro)
  corrigir(@CurrentUser() conta: Conta, @Param('vinculoId', uuid) vinculoId: string,
    @Param('id', uuid) id: string, @Body() dados: CorrigirAvaliacaoDto) {
    return this.avaliacoes.corrigir(conta.id, vinculoId, id, dados);
  }

  @Post(':id/publicar')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'vinculoId', format: 'uuid' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: AvaliacaoDto })
  @ApiConflictResponse(erro)
  @ApiQuery({ name: 'versaoDoRascunho', required: false, type: Number, description: 'Publishes only if the draft is still at this version; otherwise 409.' })
  publicar(
    @CurrentUser() conta: Conta, @Param('vinculoId', uuid) vinculoId: string, @Param('id', uuid) id: string,
    @Query('versaoDoRascunho', new ParseIntPipe({ optional: true })) versaoDoRascunho?: number,
  ) {
    return this.avaliacoes.publicar(conta.id, vinculoId, id, versaoDoRascunho);
  }

  @Post(':id/fotos')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(ThrottlePorContaGuard)
  @Throttle({ default: { limit: LIMITE_ENVIOS_FOTO_POR_MINUTO, ttl: 60_000 } })
  // O semáforo vem antes do multer: pedido recusado não chega a bufferizar o arquivo.
  @UseInterceptors(SemaforoAnexosInterceptor, FileInterceptor('foto', {
    limits: { files: 1, fields: 1, fieldSize: 32, fileSize: LIMITE_FOTO_AVALIACAO + 2 },
  }))
  @ApiParam({ name: 'vinculoId', format: 'uuid' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['foto'], properties: {
    foto: { type: 'string', format: 'binary', description: 'Imagem JPEG ou PNG, até 20 MiB.' },
    pose: { type: 'string', enum: [...POSES_FOTO_AVALIACAO], description: 'Opcional: de que ângulo a foto foi tirada.' },
  } } })
  @ApiOkResponse({ type: FotoAvaliacaoRecebidaDto })
  @ApiConflictResponse(erro)
  @ApiResponse({ status: 413, schema: erroAvaliacaoSchema, description: 'Arquivo excede o limite de processamento multipart.' })
  @ApiTooManyRequestsResponse({ description: 'Limite de envios de foto por conta excedido, ou já há um arquivo em transferência nesta conta.' })
  @ApiServiceUnavailableResponse({ description: 'Limite de arquivos em transferência no servidor. Repita após Retry-After.' })
  anexarFoto(@CurrentUser() conta: Conta, @Param('vinculoId', uuid) vinculoId: string,
    @Param('id', uuid) id: string, @UploadedFile() foto?: { buffer: Buffer; mimetype?: string }, @Body('pose') pose?: unknown) {
    return this.avaliacoes.anexarFoto(conta.id, vinculoId, id, foto, pose);
  }

  @Get('consulta/:papel/:id/fotos/:fotoId')
  @UseGuards(ThrottlePorContaGuard)
  @Throttle({ default: { limit: LIMITE_DOWNLOADS_FOTO_POR_MINUTO, ttl: 60_000 } })
  @UseInterceptors(SemaforoAnexosInterceptor)
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiParam({ name: 'vinculoId', format: 'uuid' })
  @ApiParam({ name: 'papel', enum: papeis })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiParam({ name: 'fotoId', format: 'uuid' })
  @ApiTooManyRequestsResponse({ description: 'Limite de downloads de foto por conta excedido, ou já há um arquivo em transferência nesta conta.' })
  @ApiServiceUnavailableResponse({ description: 'Limite de arquivos em transferência no servidor. Repita após Retry-After.' })
  @ApiProduces('image/jpeg', 'image/png')
  @ApiOkResponse({ description: 'Conteúdo binário privado.', schema: { type: 'string', format: 'binary' } })
  async abrirFoto(@CurrentUser() conta: Conta, @Param('vinculoId', uuid) vinculoId: string,
    @Param('papel', new ParseEnumPipe(papeis)) papel: PapelNoVinculo,
    @Param('id', uuid) id: string, @Param('fotoId', uuid) fotoId: string) {
    const foto = await this.avaliacoes.abrirFoto(conta.id, vinculoId, papel, id, fotoId);
    return new StreamableFile(foto.conteudo, { type: foto.tipo, length: foto.tamanho });
  }
}
