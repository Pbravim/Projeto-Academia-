import { Body, Controller, Get, Header, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import {
  ConsultaCadastroProfissionalDto,
  PedidoCadastroProfissionalDto,
  RevisarCadastroProfissionalDto,
  SolicitarCadastroProfissionalDto,
} from './cadastro-profissional.dto';
import { CadastroProfissionalService } from './cadastro-profissional.service';

@ApiTags('cadastro-profissional')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('cadastro-profissional')
export class CadastroProfissionalController {
  constructor(private readonly cadastro: CadastroProfissionalService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: ConsultaCadastroProfissionalDto })
  consultar(@CurrentUser() user: { id: string }) {
    return this.cadastro.consultar(user.id);
  }

  @Post()
  @Header('Cache-Control', 'no-store')
  @ApiCreatedResponse({ type: PedidoCadastroProfissionalDto })
  solicitar(@CurrentUser() user: { id: string }, @Body() dados: SolicitarCadastroProfissionalDto) {
    return this.cadastro.solicitar(user.id, dados);
  }

  @Get('revisao')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: [PedidoCadastroProfissionalDto] })
  listarPendentes(@CurrentUser() user: { id: string }) {
    return this.cadastro.listarPendentes(user.id);
  }

  @Post('revisao/:id')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: PedidoCadastroProfissionalDto })
  revisar(
    @CurrentUser() user: { id: string },
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dados: RevisarCadastroProfissionalDto,
  ) {
    return this.cadastro.revisar(user.id, id, dados.resultado);
  }
}
