import { Body, Controller, Get, Header, HttpCode, HttpStatus, Post, UseGuards, UseInterceptors } from '@nestjs/common';
import {
  ApiBadRequestResponse, ApiBearerAuth, ApiExcludeController, ApiNoContentResponse, ApiOkResponse, ApiOperation,
  ApiServiceUnavailableResponse, ApiTags, ApiTooManyRequestsResponse, ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { erroSenhaSchema } from '../auth/senha/senha.dto';
import { ThrottlePorContaGuard } from '../transferencias-binarias/limites-transferencia';

import { ExcluirContaDto } from './conta.dto';
import { ExclusaoContaService } from './exclusao-conta.service';
import { ExportacaoContaService } from './exportacao-conta.service';
import { SemaforoExportacaoInterceptor } from './limite-exportacao';

const erro = { schema: erroSenhaSchema };

/** Direitos do titular (LGPD). Fora do documento OpenAPI pelo mesmo motivo de `SenhaController`. */
@ApiExcludeController()
@ApiTags('conta')
@ApiBearerAuth()
@ApiUnauthorizedResponse(erro)
@ApiTooManyRequestsResponse(erro)
@UseGuards(ThrottlerGuard, JwtAuthGuard, ThrottlePorContaGuard)
@Controller('conta')
export class ContaController {
  constructor(
    private readonly exclusao: ExclusaoContaService,
    private readonly exportacao: ExportacaoContaService,
  ) {}

  // POST com corpo, e não DELETE: a senha não pode ir na URL, e nem todo intermediário repassa corpo de DELETE.
  @Post('excluir')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Apaga a conta e os dados dela na hora, sem volta. Exige a senha atual.' })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ ...erro, description: 'Corpo inválido ou senha atual incorreta.' })
  excluir(@CurrentUser() conta: { id: string }, @Body() { senhaAtual }: ExcluirContaDto): Promise<void> {
    return this.exclusao.excluir(conta.id, senhaAtual);
  }

  // Lê a conta inteira: poucas vezes por janela bastam para quem quer uma cópia.
  @Get('exportacao')
  @Throttle({ default: { limit: 5, ttl: 600_000 } })
  @UseInterceptors(SemaforoExportacaoInterceptor)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Todos os dados pessoais da conta no servidor, por seção.' })
  @ApiOkResponse({ schema: { type: 'object' } })
  @ApiServiceUnavailableResponse(erro)
  exportar(@CurrentUser() conta: { id: string }) {
    return this.exportacao.gerar(conta.id);
  }
}
