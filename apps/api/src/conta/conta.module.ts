import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { ConviteAcompanhamentoModule } from '../convites-acompanhamento/convite-acompanhamento.module';
import { TransferenciasBinariasModule } from '../transferencias-binarias/transferencias-binarias.module';

import { ContaController } from './conta.controller';
import { ExclusaoContaService } from './exclusao-conta.service';
import { ExportacaoContaService } from './exportacao-conta.service';

@Module({
  imports: [AuthModule, ConviteAcompanhamentoModule, TransferenciasBinariasModule],
  controllers: [ContaController],
  providers: [ExclusaoContaService, ExportacaoContaService],
})
export class ContaModule {}
