import type { PapelNoVinculo, RegistroVinculoAcompanhamento } from '@academia/contracts';
import { Controller, Get, Header, HttpCode, Logger, Param, ParseEnumPipe, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiNotFoundResponse, ApiOkResponse, ApiParam, ApiProperty, ApiPropertyOptional, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { FilaConviteAcompanhamentoService } from '../convites-acompanhamento/fila-convite-acompanhamento.service';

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
  @ApiPropertyOptional({ enum: [true], description: 'Só para o personal: o vínculo ativo está em Modo de consulta pela redução do limite de alunos ativos.' })
  emConsulta?: true;
}

@ApiTags('vinculos-acompanhamento')
@ApiBearerAuth()
@ApiUnauthorizedResponse()
@UseGuards(JwtAuthGuard)
@Controller('vinculos-acompanhamento')
export class VinculoAcompanhamentoController {
  private readonly logger = new Logger(VinculoAcompanhamentoController.name);
  constructor(
    private readonly service: VinculoAcompanhamentoService,
    private readonly fila: FilaConviteAcompanhamentoService,
  ) {}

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
  async encerrar(
    @CurrentUser() conta: Conta,
    @Param('papel', new ParseEnumPipe(papeis)) papel: PapelNoVinculo,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const { registro: atualizado, personalId, transicao } = await this.service.encerrarComTransicao(conta.id, papel, id);
    if (transicao) {
      try { await this.fila.reconciliar(personalId); }
      catch (erro) { this.logger.error('Falha ao reconciliar após encerramento; o próximo ciclo retomará a fila.', erro); }
    }
    return atualizado;
  }
}
