import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse, ApiBearerAuth, ApiConflictResponse, ApiForbiddenResponse, ApiNotFoundResponse, ApiOkResponse,
  ApiServiceUnavailableResponse, ApiTags, ApiTooManyRequestsResponse, ApiUnauthorizedResponse, ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ThrottlePorContaGuard } from '../transferencias-binarias/limites-transferencia';

import {
  AvaliacaoTreinoIaConcluidaDto, AvaliarTreinoIaDto, ConsultaAvaliacoesTreinoIaDto, DecidirPropostaAlteracaoIaDto, ErroAvaliacaoTreinoIaDto,
  PropostaAlteracaoIaParamsDto, ResultadoAvaliacaoTreinoIaDto,
} from './avaliacao-treino-ia.dto';
import { AvaliacaoTreinoIaService } from './avaliacao-treino-ia.service';
import { THROTTLE_PEDIDOS_IA } from './limite-pedidos-ia';

const erro = { type: ErroAvaliacaoTreinoIaDto };

@ApiTags('ia-treinos')
@ApiBearerAuth()
@ApiUnauthorizedResponse(erro)
@UseGuards(JwtAuthGuard)
@Controller('ia/treinos/avaliacoes')
export class AvaliacaoTreinoIaController {
  constructor(private readonly avaliacoes: AvaliacaoTreinoIaService) {}

  /**
   * Avaliação de treino com IA das fichas e do histórico de um aluno do personal da sessão. Devolve
   * o relatório em três partes (nenhuma ficha é alterada) ou as perguntas da IA quando falta
   * informação essencial.
   */
  @Post()
  @UseGuards(ThrottlePorContaGuard)
  @Throttle(THROTTLE_PEDIDOS_IA)
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: ResultadoAvaliacaoTreinoIaDto })
  @ApiBadRequestResponse(erro)
  @ApiForbiddenResponse({
    ...erro,
    description: 'Sem permissão. `code` diz o motivo: `COTA_IA_SEM_ASSINATURA_VIGENTE` (a cota exige assinatura vigente; o Prazo de '
      + 'tolerância não vale), `COTA_IA_SEM_CREDITO`, `ASSINATURA_EM_CONSULTA` ou `VINCULO_EM_CONSULTA`.',
  })
  @ApiNotFoundResponse(erro)
  @ApiConflictResponse({
    ...erro,
    description: '`AVALIACAO_IA_EM_ANDAMENTO` (o mesmo pedido ainda está sendo processado), `AVALIACAO_IA_ID_REUTILIZADO` ou '
      + '`AVALIACAO_IA_SEM_FICHA` (o vínculo não tem ficha vigente).',
  })
  @ApiTooManyRequestsResponse({ ...erro, description: 'Pedidos demais nesta conta no último minuto. Veja `Retry-After`.' })
  @ApiUnprocessableEntityResponse({ ...erro, description: '`IA_PEDIDO_GRANDE_DEMAIS`: nada foi enviado à IA nem consumido.' })
  @ApiServiceUnavailableResponse({ ...erro, description: '`IA_INDISPONIVEL`: a IA falhou; nenhum Crédito de IA foi consumido.' })
  avaliar(@CurrentUser() conta: { id: string }, @Body() dados: AvaliarTreinoIaDto) {
    return this.avaliacoes.avaliar(conta.id, dados);
  }

  /** Avaliações concluídas mais recentes do vínculo, com a decisão de cada proposta. */
  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: [AvaliacaoTreinoIaConcluidaDto] })
  @ApiBadRequestResponse(erro)
  @ApiForbiddenResponse(erro)
  @ApiNotFoundResponse(erro)
  recentes(@CurrentUser() conta: { id: string }, @Query() consulta: ConsultaAvaliacoesTreinoIaDto) {
    return this.avaliacoes.recentes(conta.id, consulta.vinculoId);
  }

  /**
   * Decisão do personal sobre UMA proposta de alteração. Aprovar publica nova versão da ficha, em
   * nome dele, só com esta alteração; rejeitar não altera nada. Devolve a avaliação atualizada.
   */
  @Post(':id/propostas/:numero/decisao')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: AvaliacaoTreinoIaConcluidaDto })
  @ApiBadRequestResponse(erro)
  @ApiForbiddenResponse({ ...erro, description: '`ASSINATURA_EM_CONSULTA` ou `VINCULO_EM_CONSULTA`: aprovar exige o atendimento ativo.' })
  @ApiNotFoundResponse(erro)
  @ApiConflictResponse({
    ...erro,
    description: '`FICHA_ALTERADA_DESDE_A_AVALIACAO` (a ficha mudou ou foi retirada depois da avaliação; nada é sobrescrito), '
      + '`PROPOSTA_IA_JA_DECIDIDA` (já tem a decisão contrária) ou `PROPOSTA_IA_NAO_APLICAVEL` (o exercício saiu do catálogo).',
  })
  decidir(
    @CurrentUser() conta: { id: string }, @Param() { id, numero }: PropostaAlteracaoIaParamsDto, @Body() dados: DecidirPropostaAlteracaoIaDto,
  ) {
    return this.avaliacoes.decidir(conta.id, id, numero, dados);
  }
}
