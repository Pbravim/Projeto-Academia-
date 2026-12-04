import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { PilotoProfissionalModule } from '../piloto-profissional/piloto-profissional.module';
import { PrismaModule } from '../prisma/prisma.module';
import { VinculoAcompanhamentoModule } from '../vinculos-acompanhamento/vinculo-acompanhamento.module';

import { ChatAcompanhamentoController } from './chat-acompanhamento.controller';
import { ChatAcompanhamentoService } from './chat-acompanhamento.service';

@Module({
  imports: [AuthModule, PrismaModule, VinculoAcompanhamentoModule, PilotoProfissionalModule],
  controllers: [ChatAcompanhamentoController],
  providers: [ChatAcompanhamentoService],
})
export class ChatAcompanhamentoModule {}
