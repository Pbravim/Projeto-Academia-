import { Controller, Delete, Get, Header, Param, ParseUUIDPipe, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import { ConsultaEquipePilotoProfissionalDto, ConsultaPilotoProfissionalDto, ListaEquipePilotoProfissionalDto } from './piloto-profissional.dto';
import { PilotoProfissionalService } from './piloto-profissional.service';

@ApiTags('piloto-profissional')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('piloto-profissional')
export class PilotoProfissionalController {
  constructor(private readonly piloto: PilotoProfissionalService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: ConsultaPilotoProfissionalDto })
  consultar(@CurrentUser() user: { id: string }) {
    return this.piloto.consultar(user.id);
  }

  @Get('equipe')
  @Header('Cache-Control', 'no-store')
  @ApiQuery({ name: 'cursor', required: false, schema: { type: 'string', format: 'uuid' } })
  @ApiOkResponse({ type: ListaEquipePilotoProfissionalDto })
  listarEquipe(
    @CurrentUser() user: { id: string },
    @Query('cursor', new ParseUUIDPipe({ version: '4', optional: true })) cursor?: string,
  ) {
    return this.piloto.listarEquipe(user.id, cursor);
  }

  @Get('equipe/:userId')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: ConsultaEquipePilotoProfissionalDto })
  consultarEquipe(@CurrentUser() user: { id: string }, @Param('userId', new ParseUUIDPipe({ version: '4' })) userId: string) {
    return this.piloto.consultarEquipe(user.id, userId);
  }

  @Put('equipe/:userId')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: ConsultaEquipePilotoProfissionalDto })
  conceder(@CurrentUser() user: { id: string }, @Param('userId', new ParseUUIDPipe({ version: '4' })) userId: string) {
    return this.piloto.definirLiberacao(user.id, userId, true);
  }

  @Delete('equipe/:userId')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: ConsultaEquipePilotoProfissionalDto })
  revogar(@CurrentUser() user: { id: string }, @Param('userId', new ParseUUIDPipe({ version: '4' })) userId: string) {
    return this.piloto.definirLiberacao(user.id, userId, false);
  }
}
