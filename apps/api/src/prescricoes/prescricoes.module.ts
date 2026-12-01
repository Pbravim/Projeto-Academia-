import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { PilotoProfissionalModule } from '../piloto-profissional/piloto-profissional.module';
import { VinculoAcompanhamentoModule } from '../vinculos-acompanhamento/vinculo-acompanhamento.module';

import { MidiasPrescritasController } from './midias-prescritas.controller';
import { MidiasPrescritasService } from './midias-prescritas.service';
import { PrescricoesController } from './prescricoes.controller';
import { PrescricoesService } from './prescricoes.service';
import { SessoesPrescritasService } from './sessoes-prescritas.service';

@Module({
  imports: [AuthModule, PilotoProfissionalModule, VinculoAcompanhamentoModule],
  controllers: [PrescricoesController, MidiasPrescritasController],
  providers: [PrescricoesService, SessoesPrescritasService, MidiasPrescritasService],
})
export class PrescricoesModule {}
