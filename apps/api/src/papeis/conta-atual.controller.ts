import { Controller, Get, Header, NotFoundException, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import { PapeisService } from './papeis.service';

@ApiTags('auth')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('auth')
export class ContaAtualController {
  constructor(private readonly papeis: PapeisService) {}

  @Get('me')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Conta autenticada, papel e permissões no painel' })
  async eu(@CurrentUser() user: { id: string }) {
    const conta = await this.papeis.contaAtual(user.id);
    if (!conta) throw new NotFoundException('Conta não encontrada.');
    return conta;
  }
}
