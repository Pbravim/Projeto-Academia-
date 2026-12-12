import {
  Body, Controller, Delete, Get, Header, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query,
  StreamableFile, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth, ApiBody, ApiConsumes, ApiCreatedResponse, ApiExtraModels, ApiOkResponse, ApiQuery, ApiTags, getSchemaPath,
} from '@nestjs/swagger';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import {
  ConsultaCadastroProfissionalDto,
  FilaRevalidacaoCrefDto,
  PedidoCadastroProfissionalDto,
  ReapresentarCadastroProfissionalDto,
  RevisarCadastroProfissionalDto,
  SolicitarCadastroProfissionalDto,
} from './cadastro-profissional.dto';
import { CadastroProfissionalService } from './cadastro-profissional.service';
import { type ArquivoCip, LIMITE_CIP_BYTES } from './cip';

@ApiTags('cadastro-profissional')
@ApiBearerAuth()
@ApiExtraModels(ReapresentarCadastroProfissionalDto)
@UseGuards(JwtAuthGuard)
@Controller('cadastro-profissional')
export class CadastroProfissionalController {
  constructor(private readonly cadastro: CadastroProfissionalService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: ConsultaCadastroProfissionalDto })
  consultar(@CurrentUser() user: { id: string }) {
    return this.cadastro.consultar(user.id);
  }

  @Post()
  @Header('Cache-Control', 'no-store')
  @ApiCreatedResponse({ type: PedidoCadastroProfissionalDto })
  solicitar(@CurrentUser() user: { id: string }, @Body() dados: SolicitarCadastroProfissionalDto) {
    return this.cadastro.solicitar(user.id, dados);
  }

  @Post('reapresentacao')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @UseInterceptors(FileInterceptor('cip', {
    limits: { fields: 5, files: 1, fieldSize: 1024, fileSize: LIMITE_CIP_BYTES + 1 },
  }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { allOf: [
    { $ref: getSchemaPath(ReapresentarCadastroProfissionalDto) },
    { properties: { cip: { type: 'string', format: 'binary', description: 'JPEG ou PNG, até 5 MiB.' } } },
  ] } })
  @ApiOkResponse({ type: PedidoCadastroProfissionalDto })
  reapresentar(
    @CurrentUser() user: { id: string },
    @Body() dados: ReapresentarCadastroProfissionalDto,
    @UploadedFile() cip?: ArquivoCip,
  ) {
    return this.cadastro.reapresentar(user.id, dados, cip);
  }

  @Get(':id/cip')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOkResponse({ content: {
    'image/jpeg': { schema: { type: 'string', format: 'binary' } },
    'image/png': { schema: { type: 'string', format: 'binary' } },
  } })
  async abrirCip(
    @CurrentUser() user: { id: string },
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    const { tipo, conteudo } = await this.cadastro.abrirCip(user.id, id);
    const extensao = tipo === 'image/png' ? 'png' : 'jpg';
    return new StreamableFile(conteudo, {
      type: tipo,
      disposition: `inline; filename="cip.${extensao}"`,
      length: conteudo.length,
    });
  }

  @Delete()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: PedidoCadastroProfissionalDto })
  encerrar(@CurrentUser() user: { id: string }) {
    return this.cadastro.encerrar(user.id);
  }

  @Get('revisao')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: [PedidoCadastroProfissionalDto] })
  listarPendentes(@CurrentUser() user: { id: string }) {
    return this.cadastro.listarPendentes(user.id);
  }

  @Get('revisao/revalidacoes')
  @Header('Cache-Control', 'no-store')
  @ApiQuery({ name: 'cursor', required: false, schema: { type: 'string', format: 'uuid' } })
  @ApiOkResponse({ type: FilaRevalidacaoCrefDto })
  listarRevalidacoes(
    @CurrentUser() user: { id: string },
    @Query('cursor', new ParseUUIDPipe({ version: '4', optional: true })) cursor?: string,
  ) {
    return this.cadastro.listarRevalidacoes(user.id, cursor);
  }

  @Post('revisao/:id')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: PedidoCadastroProfissionalDto })
  revisar(
    @CurrentUser() user: { id: string },
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dados: RevisarCadastroProfissionalDto,
  ) {
    return this.cadastro.revisar(user.id, id, dados);
  }
}
