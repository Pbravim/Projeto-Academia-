import type { PapelNoVinculo } from '@academia/contracts';
import {
  Body, Controller, Get, Header, HttpCode, Param, ParseEnumPipe, ParseUUIDPipe, Post, Put, StreamableFile,
  UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBadRequestResponse, ApiBearerAuth, ApiBody, ApiConflictResponse, ApiConsumes, ApiForbiddenResponse,
  ApiNotFoundResponse, ApiOkResponse, ApiParam, ApiProduces, ApiResponse, ApiTags, ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import {
  AvaliacaoDto, CorrigirAvaliacaoDto, erroAvaliacaoSchema, FotoAvaliacaoRecebidaDto, MarcarAvaliacaoVistaDto,
  RevisaoAvaliacaoDto, SalvarAvaliacaoDto,
} from './avaliacoes.dto';
import { AvaliacoesService, LIMITE_FOTO_AVALIACAO } from './avaliacoes.service';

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
  publicar(@CurrentUser() conta: Conta, @Param('vinculoId', uuid) vinculoId: string, @Param('id', uuid) id: string) {
    return this.avaliacoes.publicar(conta.id, vinculoId, id);
  }

  @Post(':id/fotos')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @UseInterceptors(FileInterceptor('foto', {
    limits: { files: 1, fields: 0, fileSize: LIMITE_FOTO_AVALIACAO + 2 },
  }))
  @ApiParam({ name: 'vinculoId', format: 'uuid' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['foto'], properties: {
    foto: { type: 'string', format: 'binary', description: 'Imagem JPEG ou PNG, até 20 MiB.' },
  } } })
  @ApiOkResponse({ type: FotoAvaliacaoRecebidaDto })
  @ApiConflictResponse(erro)
  @ApiResponse({ status: 413, schema: erroAvaliacaoSchema, description: 'Arquivo excede o limite de processamento multipart.' })
  anexarFoto(@CurrentUser() conta: Conta, @Param('vinculoId', uuid) vinculoId: string,
    @Param('id', uuid) id: string, @UploadedFile() foto?: { buffer: Buffer; mimetype?: string }) {
    return this.avaliacoes.anexarFoto(conta.id, vinculoId, id, foto);
  }

  @Get('consulta/:papel/:id/fotos/:fotoId')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiParam({ name: 'vinculoId', format: 'uuid' })
  @ApiParam({ name: 'papel', enum: papeis })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiParam({ name: 'fotoId', format: 'uuid' })
  @ApiProduces('image/jpeg', 'image/png')
  @ApiOkResponse({ description: 'Conteúdo binário privado.', schema: { type: 'string', format: 'binary' } })
  async abrirFoto(@CurrentUser() conta: Conta, @Param('vinculoId', uuid) vinculoId: string,
    @Param('papel', new ParseEnumPipe(papeis)) papel: PapelNoVinculo,
    @Param('id', uuid) id: string, @Param('fotoId', uuid) fotoId: string) {
    const foto = await this.avaliacoes.abrirFoto(conta.id, vinculoId, papel, id, fotoId);
    return new StreamableFile(foto.conteudo, { type: foto.tipo, length: foto.tamanho });
  }
}
