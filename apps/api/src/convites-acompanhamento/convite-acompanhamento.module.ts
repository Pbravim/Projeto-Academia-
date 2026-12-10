import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { CadastroProfissionalModule } from '../cadastro-profissional/cadastro-profissional.module';
import { PilotoProfissionalModule } from '../piloto-profissional/piloto-profissional.module';

import { ConviteAcompanhamentoController } from './convite-acompanhamento.controller';
import { ConviteAcompanhamentoMailer } from './convite-acompanhamento.mailer';
import { ConviteAcompanhamentoService } from './convite-acompanhamento.service';
import {
  FilaConviteAcompanhamentoService,
  RELOGIO_FILA_CONVITES,
  RelogioPostgresFilaConvites,
} from './fila-convite-acompanhamento.service';
import { FilaConviteAcompanhamentoWorker } from './fila-convite-acompanhamento.worker';

@Module({
  imports: [AuthModule, CadastroProfissionalModule, PilotoProfissionalModule],
  controllers: [ConviteAcompanhamentoController],
  providers: [
    ConviteAcompanhamentoService,
    ConviteAcompanhamentoMailer,
    FilaConviteAcompanhamentoService,
    FilaConviteAcompanhamentoWorker,
    { provide: RELOGIO_FILA_CONVITES, useClass: RelogioPostgresFilaConvites },
  ],
  exports: [FilaConviteAcompanhamentoService],
})
export class ConviteAcompanhamentoModule {}
