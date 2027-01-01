import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse, ApiBearerAuth, ApiForbiddenResponse, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiParam, ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { acompanhamentoSomenteLeituraSchema } from '../assinatura-profissional/acompanhamento-somente-leitura';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import { erroPrescricaoSchema } from './prescricoes.dto';
import {
  AlterarCompartilhamentoRelatorioCicloDto, CompartilhamentoRelatorioCicloDto, EnviarRelatorioCicloDto, RelatorioCicloEnviadoDto,
  RelatoriosCicloDoVinculoDto,
} from './relatorios-ciclo.dto';
import { RelatoriosCicloService } from './relatorios-ciclo.service';

const erro = { schema: erroPrescricaoSchema };
const vinculo = { name: 'vinculoId', schema: { type: 'string', format: 'uuid' } } as const;

@ApiTags('relatórios de ciclo')
@ApiBearerAuth()
@ApiUnauthorizedResponse(erro)
@ApiNotFoundResponse(erro)
@UseGuards(JwtAuthGuard)
@Controller('relatorios-ciclo/vinculos/:vinculoId')
export class RelatoriosCicloController {
  constructor(private readonly relatorios: RelatoriosCicloService) {}

  @Get('compartilhamento')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Aluno: se compartilha o relatório de ciclo neste vínculo.' })
  @ApiParam(vinculo)
  @ApiOkResponse({ type: CompartilhamentoRelatorioCicloDto })
  compartilhamento(@CurrentUser() conta: { id: string }, @Param('vinculoId', ParseUUIDPipe) vinculoId: string) {
    return this.relatorios.compartilhamento(conta.id, vinculoId);
  }

  // POST: o cliente do app só fala GET e POST.
  @Post('compartilhamento')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Aluno: liga ou desliga o compartilhamento; desligar apaga as cópias.' })
  @ApiParam(vinculo)
  @ApiOkResponse({ type: CompartilhamentoRelatorioCicloDto })
  @ApiBadRequestResponse(erro)
  alterar(
    @CurrentUser() conta: { id: string }, @Param('vinculoId', ParseUUIDPipe) vinculoId: string,
    @Body() dados: AlterarCompartilhamentoRelatorioCicloDto,
  ) {
    return this.relatorios.alterar(conta.id, vinculoId, dados.compartilhando);
  }

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Aluno: envia a cópia do relatório do ciclo de um plano deste personal.' })
  @ApiParam(vinculo)
  @ApiOkResponse({ type: RelatorioCicloEnviadoDto })
  @ApiBadRequestResponse(erro)
  // `anyOf`: a recusa com `code` também cabe no erro comum, e `oneOf` exigiria casar com um só.
  @ApiForbiddenResponse({ schema: { anyOf: [acompanhamentoSomenteLeituraSchema, erroPrescricaoSchema] }, description: 'Compartilhamento desligado, ou vínculo só para leitura no momento: `code` `ACOMPANHAMENTO_SOMENTE_LEITURA`, sem revelar o motivo ao aluno.' })
  enviar(@CurrentUser() conta: { id: string }, @Param('vinculoId', ParseUUIDPipe) vinculoId: string, @Body() dados: EnviarRelatorioCicloDto) {
    return this.relatorios.enviar(conta.id, vinculoId, dados);
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Personal: relatórios de ciclo que o aluno compartilha.' })
  @ApiParam(vinculo)
  @ApiOkResponse({ type: RelatoriosCicloDoVinculoDto })
  @ApiForbiddenResponse(erro)
  recebidos(@CurrentUser() conta: { id: string }, @Param('vinculoId', ParseUUIDPipe) vinculoId: string) {
    return this.relatorios.recebidos(conta.id, vinculoId);
  }
}
