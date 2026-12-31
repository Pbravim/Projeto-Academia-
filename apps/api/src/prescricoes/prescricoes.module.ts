import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { PilotoProfissionalModule } from '../piloto-profissional/piloto-profissional.module';
import { VinculoAcompanhamentoModule } from '../vinculos-acompanhamento/vinculo-acompanhamento.module';

import { MidiasPrescritasController } from './midias-prescritas.controller';
import { MidiasPrescritasService } from './midias-prescritas.service';
import { PlanosPrescritosController } from './planos-prescritos.controller';
import { PlanosPrescritosService } from './planos-prescritos.service';
import { PrescricoesController } from './prescricoes.controller';
import { PrescricoesService } from './prescricoes.service';
import { PropostasPlanoController } from './propostas-plano.controller';
import { PropostasPlanoService } from './propostas-plano.service';
import { ResumoAcompanhamentoService } from './resumo-acompanhamento.service';
import { SessoesPrescritasService } from './sessoes-prescritas.service';

@Module({
  imports: [AuthModule, PilotoProfissionalModule, VinculoAcompanhamentoModule],
  controllers: [PrescricoesController, MidiasPrescritasController, PropostasPlanoController, PlanosPrescritosController],
  providers: [
    PrescricoesService, SessoesPrescritasService, MidiasPrescritasService, PropostasPlanoService, ResumoAcompanhamentoService,
    PlanosPrescritosService,
  ],
  // A Avaliação de treino com IA (#136) publica a alteração aprovada pelas regras de prescrição.
  exports: [PrescricoesService],
})
export class PrescricoesModule {}
