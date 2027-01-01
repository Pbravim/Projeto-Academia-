import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse, ApiBearerAuth, ApiConflictResponse, ApiForbiddenResponse, ApiNotFoundResponse,
  ApiOkResponse, ApiParam, ApiTags, ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import { erroPrescricaoSchema } from './prescricoes.dto';
import {
  DiaPlanoAplicadoDto, EnviarPropostaPlanoSemanalDto, EnviarSubstituicaoPlanoDto, PropostaPlanoSemanalRecebidaDto, SelecionarDiaPropostaDto,
} from './propostas-plano.dto';
import { PropostasPlanoService } from './propostas-plano.service';

const erro = { schema: erroPrescricaoSchema };

@ApiTags('propostas de plano semanal')
@ApiBearerAuth()
@ApiUnauthorizedResponse(erro)
@UseGuards(JwtAuthGuard)
@Controller('prescricoes/propostas-plano')
export class PropostasPlanoController {
  constructor(private readonly propostas: PropostasPlanoService) {}

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: PropostaPlanoSemanalRecebidaDto })
  @ApiBadRequestResponse(erro)
  @ApiForbiddenResponse(erro)
  @ApiNotFoundResponse(erro)
  @ApiConflictResponse(erro)
  enviar(@CurrentUser() conta: { id: string }, @Body() dados: EnviarPropostaPlanoSemanalDto) {
    return this.propostas.enviar(conta.id, dados);
  }

  @Post('substituicoes')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: PropostaPlanoSemanalRecebidaDto })
  @ApiBadRequestResponse(erro)
  @ApiForbiddenResponse(erro)
  @ApiNotFoundResponse(erro)
  @ApiConflictResponse(erro)
  enviarSubstituicao(@CurrentUser() conta: { id: string }, @Body() dados: EnviarSubstituicaoPlanoDto) {
    return this.propostas.enviar(conta.id, dados);
  }

  @Get('recebidas')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: [PropostaPlanoSemanalRecebidaDto] })
  recebidas(@CurrentUser() conta: { id: string }) {
    return this.propostas.recebidas(conta.id);
  }

  @Get('substituicoes')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: [PropostaPlanoSemanalRecebidaDto] })
  substituicoes(@CurrentUser() conta: { id: string }) {
    return this.propostas.recebidas(conta.id, true);
  }

  @Post(':id/aplicar')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiOkResponse({ type: DiaPlanoAplicadoDto })
  @ApiBadRequestResponse(erro)
  @ApiForbiddenResponse({ ...erro, description: 'Vínculo só para leitura no momento: `code` `ACOMPANHAMENTO_SOMENTE_LEITURA`, sem revelar o motivo ao aluno.' })
  @ApiNotFoundResponse(erro)
  @ApiConflictResponse(erro)
  aplicar(@CurrentUser() conta: { id: string }, @Param('id', ParseUUIDPipe) id: string, @Body() dados: SelecionarDiaPropostaDto) {
    return this.propostas.aplicarDia(conta.id, id, dados.dia);
  }
}
