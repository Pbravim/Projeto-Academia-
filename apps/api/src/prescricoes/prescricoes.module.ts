import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { PilotoProfissionalModule } from '../piloto-profissional/piloto-profissional.module';

import { PrescricoesController } from './prescricoes.controller';
import { PrescricoesService } from './prescricoes.service';
import { SessoesPrescritasService } from './sessoes-prescritas.service';

@Module({
  imports: [AuthModule, PilotoProfissionalModule],
  controllers: [PrescricoesController],
  providers: [PrescricoesService, SessoesPrescritasService],
})
export class PrescricoesModule {}
