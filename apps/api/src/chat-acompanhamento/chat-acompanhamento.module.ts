import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { PilotoProfissionalModule } from '../piloto-profissional/piloto-profissional.module';
import { PrismaModule } from '../prisma/prisma.module';
import { TransferenciasBinariasModule } from '../transferencias-binarias/transferencias-binarias.module';
import { VinculoAcompanhamentoModule } from '../vinculos-acompanhamento/vinculo-acompanhamento.module';

import { ChatAcompanhamentoController } from './chat-acompanhamento.controller';
import { ChatAcompanhamentoService } from './chat-acompanhamento.service';
import { ExpoPushTransport, PUSH_TRANSPORT, PushNotificacoesService } from './push-notificacoes.service';
/**
 * O semáforo dos anexos vem do `TransferenciasBinariasModule`, o mesmo das fotos de avaliação e da foto concedida por
 * item: um orçamento único de transferências em curso por processo e 1 por conta, somando chat e fotos.
 */
@Module({
  imports: [AuthModule, PrismaModule, VinculoAcompanhamentoModule, PilotoProfissionalModule, TransferenciasBinariasModule],
  controllers: [ChatAcompanhamentoController],
  providers: [
    ChatAcompanhamentoService,
    PushNotificacoesService,
    ExpoPushTransport,
    { provide: PUSH_TRANSPORT, useExisting: ExpoPushTransport },
  ],
})
export class ChatAcompanhamentoModule {}
