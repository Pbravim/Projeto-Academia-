import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { ConviteAcompanhamentoModule } from '../convites-acompanhamento/convite-acompanhamento.module';

import { AssinaturaProfissionalController } from './assinatura-profissional.controller';
import { AssinaturaProfissionalService } from './assinatura-profissional.service';
import { BlocosAdicionaisWorker } from './blocos-adicionais.worker';
import { PROVEDOR_COBRANCA } from './provedor-cobranca';
import { ProvedorCobrancaEmMemoria } from './provedor-cobranca-em-memoria';

@Module({
  imports: [AuthModule, ConviteAcompanhamentoModule],
  controllers: [AssinaturaProfissionalController],
  providers: [
    AssinaturaProfissionalService,
    BlocosAdicionaisWorker,
    ProvedorCobrancaEmMemoria,
    // Trocar por aqui quando o adaptador do canal real existir (#105).
    { provide: PROVEDOR_COBRANCA, useExisting: ProvedorCobrancaEmMemoria },
  ],
  exports: [AssinaturaProfissionalService],
})
export class AssinaturaProfissionalModule {}
