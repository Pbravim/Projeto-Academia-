import { Controller, Get, Header, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';

import { ErroAssinaturaProfissionalDto } from '../assinatura-profissional/assinatura-profissional.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import { ConsultaCotaProfissionalIaDto } from './cota-profissional-ia.dto';
import { CotaProfissionalIaService } from './cota-profissional-ia.service';

@ApiTags('assinatura-profissional')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ type: ErroAssinaturaProfissionalDto })
@UseGuards(JwtAuthGuard)
@Controller('assinatura-profissional/cota-ia')
export class CotaProfissionalIaController {
  constructor(private readonly cota: CotaProfissionalIaService) {}

  /** Saldo da Cota profissional de IA da conta da sessão e a data da próxima renovação. */
  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: ConsultaCotaProfissionalIaDto })
  consultar(@CurrentUser() user: { id: string }) {
    return this.cota.consultar(user.id);
  }
}
