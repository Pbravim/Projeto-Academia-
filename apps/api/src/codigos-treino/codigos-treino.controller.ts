import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse, ApiBearerAuth, ApiConflictResponse, ApiCreatedResponse, ApiNoContentResponse, ApiNotFoundResponse,
  ApiOkResponse, ApiOperation, ApiTags, ApiTooManyRequestsResponse, ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ThrottlePorContaGuard } from '../transferencias-binarias/limites-transferencia';

import { CodigoTreinoDto, erroCodigoTreinoSchema, TreinoCompartilhadoDto } from './codigos-treino.dto';
import { CodigosTreinoService } from './codigos-treino.service';

/** Por conta, na janela de um minuto. O limite de leitura é o que impede adivinhar códigos. */
export const LIMITE_LEITURAS_CODIGO_TREINO_POR_MINUTO = 10;
export const LIMITE_GERACOES_CODIGO_TREINO_POR_MINUTO = 10;

const erro = { schema: erroCodigoTreinoSchema };
interface Conta { id: string }

@ApiTags('codigos-treino')
@ApiBearerAuth()
@ApiUnauthorizedResponse(erro)
@UseGuards(JwtAuthGuard, ThrottlePorContaGuard)
@Controller('codigos-treino')
export class CodigosTreinoController {
  constructor(private readonly codigos: CodigosTreinoService) {}

  @Post()
  @Throttle({ default: { limit: LIMITE_GERACOES_CODIGO_TREINO_POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({ summary: 'Guarda uma cópia do treino e devolve um código, válido por 30 dias, para outra conta importar.' })
  @ApiCreatedResponse({ type: CodigoTreinoDto })
  @ApiBadRequestResponse(erro)
  @ApiConflictResponse({ ...erro, description: 'Limite de códigos ativos da conta.' })
  @ApiTooManyRequestsResponse(erro)
  gerar(@CurrentUser() conta: Conta, @Body() treino: TreinoCompartilhadoDto) {
    return this.codigos.gerar(conta.id, treino);
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Códigos ativos gerados pela conta.' })
  @ApiOkResponse({ type: [CodigoTreinoDto] })
  listar(@CurrentUser() conta: Conta) {
    return this.codigos.listar(conta.id);
  }

  @Get(':codigo')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: LIMITE_LEITURAS_CODIGO_TREINO_POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({ summary: 'O treino guardado no código, para importar. Não informa quem o gerou.' })
  @ApiOkResponse({ type: TreinoCompartilhadoDto })
  @ApiNotFoundResponse({ ...erro, description: 'Código inexistente, vencido ou cancelado: a resposta é a mesma.' })
  @ApiTooManyRequestsResponse(erro)
  abrir(@Param('codigo') codigo: string) {
    return this.codigos.abrir(codigo);
  }

  @Delete(':codigo')
  @HttpCode(204)
  @ApiOperation({ summary: 'Cancela um código da própria conta e apaga a cópia.' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse(erro)
  async cancelar(@CurrentUser() conta: Conta, @Param('codigo') codigo: string): Promise<void> {
    await this.codigos.cancelar(conta.id, codigo);
  }
}
