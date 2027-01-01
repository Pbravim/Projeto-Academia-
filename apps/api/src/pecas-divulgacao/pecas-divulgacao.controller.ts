import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query, StreamableFile, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse, ApiBearerAuth, ApiForbiddenResponse, ApiNotFoundResponse,
  ApiOkResponse, ApiProduces, ApiQuery, ApiTags, ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { erroPrescricaoSchema } from '../prescricoes/prescricoes.dto';

import { CanaisPecaDivulgacaoDto, CriarPecaDivulgacaoDto, PecaDivulgacaoDto } from './pecas-divulgacao.dto';
import { PecasDivulgacaoService } from './pecas-divulgacao.service';

const erro = { schema: erroPrescricaoSchema };

@ApiTags('pecas-divulgacao')
@ApiBearerAuth()
@ApiUnauthorizedResponse(erro)
@UseGuards(JwtAuthGuard)
@Controller('pecas-divulgacao')
export class PecasDivulgacaoController {
  constructor(private readonly pecas: PecasDivulgacaoService) {}

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: PecaDivulgacaoDto })
  @ApiBadRequestResponse(erro)
  @ApiForbiddenResponse(erro)
  @ApiNotFoundResponse(erro)
  criar(@CurrentUser() conta: { id: string }, @Body() dados: CriarPecaDivulgacaoDto) {
    return this.pecas.criar(conta.id, dados);
  }

  @Get('aluno')
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: [PecaDivulgacaoDto] })
  listarAluno(@CurrentUser() conta: { id: string }) { return this.pecas.listar(conta.id, 'aluno'); }

  @Get('personal')
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: [PecaDivulgacaoDto] })
  listarPersonal(@CurrentUser() conta: { id: string }) { return this.pecas.listar(conta.id, 'personal'); }

  @Post(':id/canais')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: PecaDivulgacaoDto })
  @ApiBadRequestResponse(erro)
  @ApiForbiddenResponse(erro)
  @ApiNotFoundResponse(erro)
  propor(@CurrentUser() conta: { id: string }, @Param('id', new ParseUUIDPipe()) id: string, @Body() dados: CanaisPecaDivulgacaoDto) {
    return this.pecas.proporCanais(conta.id, id, dados);
  }

  @Post(':id/aceites')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: PecaDivulgacaoDto, description: 'Aceite idempotente; registros anteriores preservam sua data.' })
  @ApiBadRequestResponse(erro)
  @ApiForbiddenResponse({ ...erro, description: 'Vínculo só para leitura no momento: `code` `ACOMPANHAMENTO_SOMENTE_LEITURA`, sem revelar o motivo ao aluno.' })
  @ApiNotFoundResponse(erro)
  aprovar(@CurrentUser() conta: { id: string }, @Param('id', new ParseUUIDPipe()) id: string, @Body() dados: CanaisPecaDivulgacaoDto) {
    return this.pecas.aprovar(conta.id, id, dados);
  }

  @Post(':id/revogacao')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: PecaDivulgacaoDto, description: 'Revogação idempotente pelo aluno titular; repetir preserva o primeiro instante.' })
  @ApiBadRequestResponse(erro)
  @ApiNotFoundResponse(erro)
  revogar(@CurrentUser() conta: { id: string }, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.pecas.revogar(conta.id, id);
  }

  @Get(':id/arquivo')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiProduces('image/svg+xml')
  @ApiQuery({ name: 'canal', required: true, type: String, maxLength: 80, description: 'Rótulo exato do canal aprovado.' })
  @ApiOkResponse({ description: 'Artefato SVG estático gerado do snapshot aprovado.', schema: { type: 'string', format: 'binary' } })
  @ApiBadRequestResponse(erro)
  @ApiNotFoundResponse(erro)
  async baixar(@CurrentUser() conta: { id: string }, @Param('id', new ParseUUIDPipe()) id: string, @Query('canal') canal?: string) {
    const arquivo = await this.pecas.baixar(conta.id, id, canal);
    return new StreamableFile(arquivo, {
      type: 'image/svg+xml', disposition: 'attachment; filename="evolucao-carga.svg"', length: arquivo.length,
    });
  }
}
