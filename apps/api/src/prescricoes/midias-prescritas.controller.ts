import {
  BadRequestException, Controller, Get, Header, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Post,
  StreamableFile, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import { LIMITE_MIDIA_PRESCRITA, MidiasPrescritasService } from './midias-prescritas.service';

@ApiTags('prescricoes')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('prescricoes')
export class MidiasPrescritasController {
  constructor(private readonly midias: MidiasPrescritasService) {}

  @Post('catalogo/:exercicioId/midia')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @UseInterceptors(FileInterceptor('midia', { limits: { files: 1, fields: 0, fileSize: LIMITE_MIDIA_PRESCRITA + 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['midia'], properties: { midia: { type: 'string', format: 'binary' } } } })
  @ApiOkResponse({ schema: { type: 'object', required: ['id'], properties: { id: { type: 'string', format: 'uuid' } } } })
  armazenar(@CurrentUser() conta: { id: string }, @Param('exercicioId') exercicioId: string,
    @UploadedFile() arquivo?: { buffer: Buffer }) {
    return this.midias.armazenar(conta.id, exercicioId, arquivo);
  }

  @Get(':id/versoes/:versao/exercicios/:exercicioId/midia')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOkResponse({ description: 'Arquivo privado ou URL externa registrada na versão.' })
  async abrir(@CurrentUser() conta: { id: string }, @Param('id', ParseUUIDPipe) id: string,
    @Param('versao', ParseIntPipe) versao: number, @Param('exercicioId') exercicioId: string) {
    if (versao < 1 || versao > 2147483647) throw new BadRequestException('Versão inválida.');
    const midia = await this.midias.abrir(conta.id, id, versao, exercicioId);
    return 'url' in midia ? midia : new StreamableFile(midia.conteudo, { type: midia.tipo, length: midia.conteudo.length });
  }
}
