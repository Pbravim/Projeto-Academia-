import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse, ApiBearerAuth, ApiConflictResponse, ApiForbiddenResponse, ApiNotFoundResponse,
  ApiOkResponse, ApiParam, ApiTags, ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { DESCRICAO_SUSPENSAO_ASSINATURA } from '../assinatura-profissional/assinatura-profissional.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import {
  ArquivarPrescricaoDto, AtualizarPrescricaoDto, BuscaCatalogoDto, ConcluirSessaoPrescritaDto, erroPrescricaoSchema, ExercicioDePrescricaoDto,
  IniciarSessaoPrescritaDto, PrescricaoRecebidaDto, PublicarPrescricaoDto, SessaoPrescritaRecebidaDto,
  SincronizarSessaoPrescritaDto, VinculoPublicavelDto,
} from './prescricoes.dto';
import { PrescricoesService } from './prescricoes.service';
import { ResumoAcompanhamentoDto } from './resumo-acompanhamento.dto';
import { ResumoAcompanhamentoService } from './resumo-acompanhamento.service';
import { SessoesPrescritasService } from './sessoes-prescritas.service';

const erro = { schema: erroPrescricaoSchema };
const idPrescricao = { name: 'id', schema: { type: 'string', format: 'uuid' } };
const uuid = new ParseUUIDPipe();

@ApiTags('prescricoes')
@ApiBearerAuth()
@ApiUnauthorizedResponse(erro)
@UseGuards(JwtAuthGuard)
@Controller('prescricoes')
export class PrescricoesController {
  constructor(
    private readonly prescricoes: PrescricoesService,
    private readonly sessoes: SessoesPrescritasService,
    private readonly resumoAcompanhamento: ResumoAcompanhamentoService,
  ) {}

  @Get('catalogo')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: [ExercicioDePrescricaoDto] })
  @ApiBadRequestResponse(erro)
  catalogo(@Query() query: BuscaCatalogoDto, @CurrentUser() conta: { id: string }) {
    return this.prescricoes.catalogo(conta.id, query.busca);
  }

  @Get('vinculos-publicaveis')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: [VinculoPublicavelDto] })
  vinculos(@CurrentUser() conta: { id: string }) {
    return this.prescricoes.vinculosPublicaveis(conta.id);
  }

  @Get('vinculos/:id')
  @Header('Cache-Control', 'no-store')
  @ApiParam(idPrescricao)
  @ApiOkResponse({ type: [PrescricaoRecebidaDto] })
  @ApiBadRequestResponse(erro)
  @ApiForbiddenResponse(erro)
  @ApiNotFoundResponse(erro)
  doVinculo(@CurrentUser() conta: { id: string }, @Param('id', uuid) id: string) {
    return this.prescricoes.doVinculo(conta.id, id);
  }

  @Get('vinculos/:id/resumo')
  @Header('Cache-Control', 'no-store')
  @ApiParam(idPrescricao)
  @ApiOkResponse({ type: ResumoAcompanhamentoDto })
  @ApiBadRequestResponse(erro)
  @ApiForbiddenResponse(erro)
  @ApiNotFoundResponse(erro)
  resumo(@CurrentUser() conta: { id: string }, @Param('id', uuid) id: string) {
    return this.resumoAcompanhamento.consultar(conta.id, id);
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: [PrescricaoRecebidaDto] })
  recebidas(@CurrentUser() conta: { id: string }) {
    return this.prescricoes.recebidas(conta.id);
  }

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: PrescricaoRecebidaDto })
  @ApiBadRequestResponse(erro)
  @ApiForbiddenResponse({ ...erro, description: DESCRICAO_SUSPENSAO_ASSINATURA })
  @ApiNotFoundResponse(erro)
  @ApiConflictResponse(erro)
  publicar(@CurrentUser() conta: { id: string }, @Body() dados: PublicarPrescricaoDto) {
    return this.prescricoes.publicar(conta.id, dados);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  @ApiParam(idPrescricao)
  @ApiOkResponse({ type: PrescricaoRecebidaDto })
  @ApiBadRequestResponse(erro)
  @ApiNotFoundResponse(erro)
  consultar(@CurrentUser() conta: { id: string }, @Param('id', uuid) id: string) {
    return this.prescricoes.consultar(conta.id, id);
  }

  @Post(':id/versoes')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiParam(idPrescricao)
  @ApiOkResponse({ type: PrescricaoRecebidaDto })
  @ApiBadRequestResponse(erro)
  @ApiForbiddenResponse(erro)
  @ApiNotFoundResponse(erro)
  @ApiConflictResponse(erro)
  atualizar(@CurrentUser() conta: { id: string }, @Param('id', uuid) id: string, @Body() dados: AtualizarPrescricaoDto) {
    return this.prescricoes.atualizar(conta.id, id, dados);
  }

  @Post(':id/retirar')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiParam(idPrescricao)
  @ApiOkResponse({ type: PrescricaoRecebidaDto })
  @ApiForbiddenResponse(erro)
  @ApiNotFoundResponse(erro)
  retirar(@CurrentUser() conta: { id: string }, @Param('id', uuid) id: string) {
    return this.prescricoes.retirar(conta.id, id);
  }

  @Post(':id/arquivamento')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiParam(idPrescricao)
  @ApiOkResponse({ type: PrescricaoRecebidaDto })
  @ApiBadRequestResponse(erro)
  @ApiNotFoundResponse(erro)
  @ApiConflictResponse(erro)
  arquivar(@CurrentUser() conta: { id: string }, @Param('id', uuid) id: string, @Body() dados: ArquivarPrescricaoDto) {
    return this.prescricoes.arquivar(conta.id, id, dados.arquivada);
  }

  @Get(':id/sessoes')
  @Header('Cache-Control', 'no-store')
  @ApiParam(idPrescricao)
  @ApiOkResponse({ type: [SessaoPrescritaRecebidaDto] })
  @ApiBadRequestResponse(erro)
  @ApiNotFoundResponse(erro)
  historico(@CurrentUser() conta: { id: string }, @Param('id', uuid) id: string) {
    return this.sessoes.listar(conta.id, id);
  }

  @Post(':id/sessoes')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiParam(idPrescricao)
  @ApiOkResponse({ type: SessaoPrescritaRecebidaDto })
  @ApiBadRequestResponse(erro)
  @ApiNotFoundResponse(erro)
  @ApiConflictResponse(erro)
  iniciar(@CurrentUser() conta: { id: string }, @Param('id', uuid) id: string, @Body() dados: IniciarSessaoPrescritaDto) {
    return this.sessoes.iniciar(conta.id, id, dados);
  }

  @Post(':id/sessoes/sincronizar')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiParam(idPrescricao)
  @ApiOkResponse({ type: SessaoPrescritaRecebidaDto })
  @ApiBadRequestResponse(erro)
  @ApiNotFoundResponse(erro)
  @ApiConflictResponse(erro)
  sincronizar(@CurrentUser() conta: { id: string }, @Param('id', uuid) id: string, @Body() dados: SincronizarSessaoPrescritaDto) {
    return this.sessoes.sincronizar(conta.id, id, dados);
  }

  @Post('sessoes/:id/concluir')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiParam(idPrescricao)
  @ApiOkResponse({ type: SessaoPrescritaRecebidaDto })
  @ApiBadRequestResponse(erro)
  @ApiNotFoundResponse(erro)
  @ApiConflictResponse(erro)
  concluir(@CurrentUser() conta: { id: string }, @Param('id', uuid) id: string, @Body() dados: ConcluirSessaoPrescritaDto) {
    return this.sessoes.concluir(conta.id, id, dados.registros);
  }
}
