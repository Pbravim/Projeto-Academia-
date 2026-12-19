import { Body, Controller, Get, Header, HttpCode, HttpStatus, Logger, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse, ApiOkResponse, ApiProduces, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';

import { respostaSuspensaoAssinatura } from '../assinatura-profissional/assinatura-profissional.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import { abrirConviteHtml, conviteCsp } from './abrir-convite';
import {
  AceitarConviteAcompanhamentoDto,
  aceiteSchema,
  consultaSchema,
  CredencialConviteAcompanhamentoDto,
  entregaSchema,
  EnviarConviteAcompanhamentoDto,
} from './convite-acompanhamento.dto';
import { ConviteAcompanhamentoService } from './convite-acompanhamento.service';
import { EVENTOS_AVISO_CONTA, FilaConviteAcompanhamentoService } from './fila-convite-acompanhamento.service';

interface Conta {
  id: string;
  email: string;
  emailVerifiedAt: Date | null;
}

@ApiTags('convites-acompanhamento')
@Controller('convites-acompanhamento')
export class ConviteAcompanhamentoController {
  private readonly logger = new Logger(ConviteAcompanhamentoController.name);
  constructor(
    private readonly service: ConviteAcompanhamentoService,
    private readonly fila: FilaConviteAcompanhamentoService,
  ) {}

  @Get('avisos')
  @Header('Cache-Control', 'no-store')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiUnauthorizedResponse()
  @ApiOkResponse({ schema: { type: 'array', items: { type: 'object', properties: {
    id: { type: 'string', format: 'uuid' }, evento: { type: 'string', enum: EVENTOS_AVISO_CONTA },
    eventoId: { type: 'string', format: 'uuid' }, criadoEm: { type: 'string', format: 'date-time' },
  }, required: ['id', 'evento', 'eventoId', 'criadoEm'] } } })
  avisos(@CurrentUser() conta: Conta) {
    return this.fila.avisos(conta.id);
  }

  @Get('abrir')
  @ApiProduces('text/html')
  @ApiOkResponse({ schema: { type: 'string' } })
  @Header('Cache-Control', 'no-store')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Referrer-Policy', 'no-referrer')
  @Header('Content-Security-Policy', conviteCsp)
  abrir(): string {
    return abrirConviteHtml;
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiForbiddenResponse(respostaSuspensaoAssinatura)
  @ApiUnauthorizedResponse()
  @ApiOkResponse({ schema: entregaSchema })
  enviar(@CurrentUser() conta: Conta, @Body() body: EnviarConviteAcompanhamentoDto) {
    return this.service.enviar(conta.id, body.email);
  }

  @Post('consultar')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiUnauthorizedResponse()
  @ApiOkResponse({ schema: consultaSchema })
  consultar(@CurrentUser() conta: Conta, @Body() body: CredencialConviteAcompanhamentoDto) {
    return this.service.consultar(conta, body.token);
  }

  @Post('aceitar')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiUnauthorizedResponse()
  @ApiOkResponse({ schema: aceiteSchema })
  async aceitar(@CurrentUser() conta: Conta, @Body() body: AceitarConviteAcompanhamentoDto) {
    const { resultado, entrouNaFila } = await this.service.aceitarComTransicao(conta.id, body.token, {
      compartilhar: body.compartilharSessoesAnteriores === true, impressao: body.impressaoSessoesAnteriores,
    });
    if (entrouNaFila) {
      try { await this.fila.reconciliarPeloToken(body.token); }
      catch (erro) { this.logger.error('Falha ao reconciliar aceite após commit; o próximo ciclo retomará a fila.', erro); }
    }
    return resultado;
  }
}
