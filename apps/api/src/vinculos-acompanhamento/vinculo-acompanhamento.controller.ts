import type { PapelNoVinculo, RegistroVinculoAcompanhamento } from '@academia/contracts';
import { Controller, Get, Header, HttpCode, Param, ParseEnumPipe, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiNotFoundResponse, ApiOkResponse, ApiParam, ApiProperty, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import { VinculoAcompanhamentoService } from './vinculo-acompanhamento.service';

const papeis = { aluno: 'aluno', personal: 'personal' } as const;
interface Conta {
  id: string;
}

class RegistroVinculoDto implements RegistroVinculoAcompanhamento {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: papeis }) papel!: PapelNoVinculo;
  @ApiProperty({ type: String, nullable: true }) nome!: string | null;
  @ApiProperty({ enum: ['ativo', 'encerrado'] }) estado!: RegistroVinculoAcompanhamento['estado'];
  @ApiProperty({ format: 'date-time' }) iniciadoEm!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) encerradoEm!: string | null;
  @ApiProperty({ enum: papeis, nullable: true }) encerradoPor!: PapelNoVinculo | null;
}

@ApiTags('vinculos-acompanhamento')
@ApiBearerAuth()
@ApiUnauthorizedResponse()
@UseGuards(JwtAuthGuard)
@Controller('vinculos-acompanhamento')
export class VinculoAcompanhamentoController {
  constructor(private readonly service: VinculoAcompanhamentoService) {}

  @Get(':papel')
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'papel', enum: papeis })
  @ApiOkResponse({ type: [RegistroVinculoDto] })
  consultar(@CurrentUser() conta: Conta, @Param('papel', new ParseEnumPipe(papeis)) papel: PapelNoVinculo) {
    return this.service.consultar(conta.id, papel);
  }

  @Post(':papel/:id/encerrar')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiParam({ name: 'papel', enum: papeis })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiNotFoundResponse()
  @ApiOkResponse({ type: RegistroVinculoDto })
  encerrar(
    @CurrentUser() conta: Conta,
    @Param('papel', new ParseEnumPipe(papeis)) papel: PapelNoVinculo,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.encerrar(conta.id, papel, id);
  }
}
