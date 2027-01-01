import { Body, Controller, Get, Header, HttpCode, Post, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse, ApiBearerAuth, ApiConflictResponse, ApiForbiddenResponse, ApiNotFoundResponse, ApiOkResponse,
  ApiServiceUnavailableResponse, ApiTags, ApiTooManyRequestsResponse, ApiUnauthorizedResponse, ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ThrottlePorContaGuard } from '../transferencias-binarias/limites-transferencia';

import {
  ConsultaGeracoesTreinoIaDto, ErroGeracaoTreinoIaDto, GeracaoTreinoIaConcluidaDto, GerarTreinoIaDto, ResultadoGeracaoTreinoIaDto,
} from './geracao-treino-ia.dto';
import { GeracaoTreinoIaService } from './geracao-treino-ia.service';
import { THROTTLE_PEDIDOS_IA } from './limite-pedidos-ia';

const erro = { type: ErroGeracaoTreinoIaDto };

@ApiTags('ia-treinos')
@ApiBearerAuth()
@ApiUnauthorizedResponse(erro)
@UseGuards(JwtAuthGuard)
@Controller('ia/treinos/geracoes')
export class GeracaoTreinoIaController {
  constructor(private readonly geracoes: GeracaoTreinoIaService) {}

  /**
   * Geração de treino com IA para um aluno do personal da sessão. Devolve uma proposta para revisão
   * (nada é publicado) ou as perguntas da IA quando falta informação essencial.
   */
  @Post()
  @UseGuards(ThrottlePorContaGuard)
  @Throttle(THROTTLE_PEDIDOS_IA)
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: ResultadoGeracaoTreinoIaDto })
  @ApiBadRequestResponse(erro)
  @ApiForbiddenResponse({
    ...erro,
    description: 'Sem permissão. `code` diz o motivo: `COTA_IA_SEM_ASSINATURA_VIGENTE` (a cota exige assinatura vigente; o Prazo de '
      + 'tolerância não vale), `COTA_IA_SEM_CREDITO`, `ASSINATURA_EM_CONSULTA` ou `VINCULO_EM_CONSULTA`.',
  })
  @ApiNotFoundResponse(erro)
  @ApiConflictResponse({ ...erro, description: '`GERACAO_IA_EM_ANDAMENTO` (o mesmo pedido ainda está sendo processado) ou `GERACAO_IA_ID_REUTILIZADO`.' })
  @ApiTooManyRequestsResponse({ ...erro, description: 'Pedidos demais nesta conta no último minuto. Veja `Retry-After`.' })
  @ApiUnprocessableEntityResponse({ ...erro, description: '`IA_PEDIDO_GRANDE_DEMAIS`: nada foi enviado à IA nem consumido.' })
  @ApiServiceUnavailableResponse({ ...erro, description: '`IA_INDISPONIVEL`: a IA falhou; nenhum Crédito de IA foi consumido.' })
  gerar(@CurrentUser() conta: { id: string }, @Body() dados: GerarTreinoIaDto) {
    return this.geracoes.gerar(conta.id, dados);
  }

  /** Gerações concluídas mais recentes do vínculo, para reabrir uma proposta que já consumiu crédito. */
  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: [GeracaoTreinoIaConcluidaDto] })
  @ApiBadRequestResponse(erro)
  @ApiForbiddenResponse(erro)
  @ApiNotFoundResponse(erro)
  recentes(@CurrentUser() conta: { id: string }, @Query() consulta: ConsultaGeracoesTreinoIaDto) {
    return this.geracoes.recentes(conta.id, consulta.vinculoId);
  }
}
