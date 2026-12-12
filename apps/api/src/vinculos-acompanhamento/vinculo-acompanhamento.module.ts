import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { ConviteAcompanhamentoModule } from '../convites-acompanhamento/convite-acompanhamento.module';
import { PilotoProfissionalModule } from '../piloto-profissional/piloto-profissional.module';
import { PrismaModule } from '../prisma/prisma.module';
import { TransferenciasBinariasModule } from '../transferencias-binarias/transferencias-binarias.module';

import { CompartilhamentoItensController } from './compartilhamento-itens.controller';
import { CompartilhamentoItensService } from './compartilhamento-itens.service';
import { CompartilhamentoSessoesController } from './compartilhamento-sessoes.controller';
import { CompartilhamentoSessoesService } from './compartilhamento-sessoes.service';
import { VinculoAcompanhamentoController } from './vinculo-acompanhamento.controller';
import { VinculoAcompanhamentoPolicy } from './vinculo-acompanhamento.policy';
import { VinculoAcompanhamentoService } from './vinculo-acompanhamento.service';

@Module({
  imports: [AuthModule, PilotoProfissionalModule, PrismaModule, ConviteAcompanhamentoModule, TransferenciasBinariasModule],
  controllers: [VinculoAcompanhamentoController, CompartilhamentoSessoesController, CompartilhamentoItensController],
  providers: [VinculoAcompanhamentoService, VinculoAcompanhamentoPolicy, CompartilhamentoSessoesService, CompartilhamentoItensService],
  exports: [VinculoAcompanhamentoPolicy],
})
export class VinculoAcompanhamentoModule {}
