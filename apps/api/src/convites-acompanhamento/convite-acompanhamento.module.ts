import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { CadastroProfissionalModule } from '../cadastro-profissional/cadastro-profissional.module';
import { PilotoProfissionalModule } from '../piloto-profissional/piloto-profissional.module';

import { ConviteAcompanhamentoController } from './convite-acompanhamento.controller';
import { ConviteAcompanhamentoMailer } from './convite-acompanhamento.mailer';
import { ConviteAcompanhamentoService } from './convite-acompanhamento.service';

@Module({
  imports: [AuthModule, CadastroProfissionalModule, PilotoProfissionalModule],
  controllers: [ConviteAcompanhamentoController],
  providers: [ConviteAcompanhamentoService, ConviteAcompanhamentoMailer],
})
export class ConviteAcompanhamentoModule {}
