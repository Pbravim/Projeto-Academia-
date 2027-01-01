import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseEnumPipe, ParseUUIDPipe, Put, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBadRequestResponse, ApiBearerAuth, ApiForbiddenResponse, ApiNoContentResponse, ApiNotFoundResponse, ApiOkResponse, ApiParam, ApiQuery, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import {
  ConfiguracaoCompartilhamentoDto, ConfiguracaoCompartilhamentoResponseDto, ConfiguracaoRetornoSessoesResponseDto,
  ErroCompartilhamentoDto, PaginaSessoesCompartilhadasDto,
} from './compartilhamento-sessoes.dto';
import { CompartilhamentoSessoesService, type OrdemDasSessoes, ordensDasSessoes } from './compartilhamento-sessoes.service';

interface Conta { id: string }
interface RespostaHttp { status(statusCode: number): RespostaHttp }

@ApiTags('compartilhamento-sessoes')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ type: ErroCompartilhamentoDto })
@UseGuards(JwtAuthGuard)
@Controller('vinculos-acompanhamento')
export class CompartilhamentoSessoesController {
  constructor(private readonly service: CompartilhamentoSessoesService) {}

  @Get('aluno/:id/compartilhamentos/sessoes')
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: ConfiguracaoCompartilhamentoResponseDto })
  @ApiNoContentResponse({ description: 'Este vínculo ainda não tem concessão.' })
  @ApiBadRequestResponse({ type: ErroCompartilhamentoDto })
  @ApiNotFoundResponse({ type: ErroCompartilhamentoDto })
  async consultar(@CurrentUser() conta: Conta, @Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) response: RespostaHttp) {
    const configuracao = await this.service.consultarAluno(conta.id, id);
    if (!configuracao) response.status(204);
    return configuracao;
  }

  @Put('aluno/:id/compartilhamentos/sessoes')
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: ConfiguracaoCompartilhamentoResponseDto })
  @ApiBadRequestResponse({ type: ErroCompartilhamentoDto })
  @ApiForbiddenResponse({ type: ErroCompartilhamentoDto, description: 'Vínculo só para leitura no momento: `code` `ACOMPANHAMENTO_SOMENTE_LEITURA`, sem revelar o motivo ao aluno.' })
  @ApiNotFoundResponse({ type: ErroCompartilhamentoDto })
  conceder(@CurrentUser() conta: Conta, @Param('id', ParseUUIDPipe) id: string, @Body() body: ConfiguracaoCompartilhamentoDto) {
    return this.service.conceder(conta.id, id, body);
  }

  @Delete('aluno/:id/compartilhamentos/sessoes')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: ConfiguracaoCompartilhamentoResponseDto })
  @ApiNoContentResponse({ description: 'Este vínculo não tinha concessão para revogar.' })
  @ApiBadRequestResponse({ type: ErroCompartilhamentoDto })
  @ApiNotFoundResponse({ type: ErroCompartilhamentoDto })
  async revogar(@CurrentUser() conta: Conta, @Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) response: RespostaHttp) {
    const configuracao = await this.service.revogar(conta.id, id);
    if (!configuracao) response.status(204);
    return configuracao;
  }

  @Get('aluno/:id/compartilhamentos/retorno')
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: ConfiguracaoRetornoSessoesResponseDto })
  @ApiNoContentResponse({ description: 'Este vínculo não recebeu sessões anteriores no aceite.' })
  @ApiBadRequestResponse({ type: ErroCompartilhamentoDto })
  @ApiNotFoundResponse({ type: ErroCompartilhamentoDto })
  async consultarRetorno(@CurrentUser() conta: Conta, @Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) response: RespostaHttp) {
    const retorno = await this.service.consultarRetornoAluno(conta.id, id);
    if (!retorno) response.status(204);
    return retorno;
  }

  @Delete('aluno/:id/compartilhamentos/retorno')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: ConfiguracaoRetornoSessoesResponseDto })
  @ApiNoContentResponse({ description: 'Este vínculo não tinha sessões anteriores para revogar.' })
  @ApiBadRequestResponse({ type: ErroCompartilhamentoDto })
  @ApiNotFoundResponse({ type: ErroCompartilhamentoDto })
  async revogarRetorno(@CurrentUser() conta: Conta, @Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) response: RespostaHttp) {
    const retorno = await this.service.revogarRetorno(conta.id, id);
    if (!retorno) response.status(204);
    return retorno;
  }

  @Get('personal/:id/compartilhamentos/sessoes')
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiQuery({ name: 'cursor', required: false, maxLength: 512, description: 'Cursor opaque, bound to the current authorization and relationship.' })
  @ApiOkResponse({ type: PaginaSessoesCompartilhadasDto })
  @ApiBadRequestResponse({ type: ErroCompartilhamentoDto })
  @ApiForbiddenResponse({ type: ErroCompartilhamentoDto })
  @ApiNotFoundResponse({ type: ErroCompartilhamentoDto })
  @ApiQuery({ name: 'ordem', required: false, enum: ordensDasSessoes, description: 'antigas (default): oldest first; recentes: newest first. A cursor only continues in the order it was issued for.' })
  listar(
    @CurrentUser() conta: Conta, @Param('id', ParseUUIDPipe) id: string, @Query('cursor') cursor?: string,
    @Query('ordem', new ParseEnumPipe(ordensDasSessoes, { optional: true })) ordem?: OrdemDasSessoes,
  ) {
    return this.service.listar(conta.id, id, cursor, ordem);
  }
}
