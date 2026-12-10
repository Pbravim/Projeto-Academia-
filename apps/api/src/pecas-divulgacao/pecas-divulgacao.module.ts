import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { PilotoProfissionalModule } from '../piloto-profissional/piloto-profissional.module';
import { VinculoAcompanhamentoModule } from '../vinculos-acompanhamento/vinculo-acompanhamento.module';

import { PecasDivulgacaoController } from './pecas-divulgacao.controller';
import { PecasDivulgacaoService } from './pecas-divulgacao.service';

@Module({
  imports: [AuthModule, PilotoProfissionalModule, VinculoAcompanhamentoModule],
  controllers: [PecasDivulgacaoController],
  providers: [PecasDivulgacaoService],
})
export class PecasDivulgacaoModule {}
