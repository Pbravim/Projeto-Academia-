import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { PilotoProfissionalModule } from '../piloto-profissional/piloto-profissional.module';
import { PrismaModule } from '../prisma/prisma.module';

import { VinculoAcompanhamentoController } from './vinculo-acompanhamento.controller';
import { VinculoAcompanhamentoPolicy } from './vinculo-acompanhamento.policy';
import { VinculoAcompanhamentoService } from './vinculo-acompanhamento.service';

@Module({
  imports: [AuthModule, PilotoProfissionalModule, PrismaModule],
  controllers: [VinculoAcompanhamentoController],
  providers: [VinculoAcompanhamentoService, VinculoAcompanhamentoPolicy],
  exports: [VinculoAcompanhamentoPolicy],
})
export class VinculoAcompanhamentoModule {}
