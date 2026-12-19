import { Module, type OnModuleInit } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { ConviteAcompanhamentoModule } from '../convites-acompanhamento/convite-acompanhamento.module';

import { AssinaturaProfissionalController } from './assinatura-profissional.controller';
import { AssinaturaProfissionalService } from './assinatura-profissional.service';
import { BlocosAdicionaisWorker } from './blocos-adicionais.worker';
import { PROVEDOR_COBRANCA } from './provedor-cobranca';
import { ProvedorCobrancaEmMemoria } from './provedor-cobranca-em-memoria';
import { ReducaoCapacidadeController } from './reducao-capacidade.controller';
import { ReducaoCapacidadeService } from './reducao-capacidade.service';
import { ReducaoCapacidadeWorker } from './reducao-capacidade.worker';
import { lancamentoPublicoDoAmbiente } from './transicao-piloto';

@Module({
  imports: [AuthModule, ConviteAcompanhamentoModule],
  controllers: [AssinaturaProfissionalController, ReducaoCapacidadeController],
  providers: [
    AssinaturaProfissionalService,
    BlocosAdicionaisWorker,
    ReducaoCapacidadeService,
    ReducaoCapacidadeWorker,
    ProvedorCobrancaEmMemoria,
    // Trocar por aqui quando o adaptador do canal real existir (#105).
    { provide: PROVEDOR_COBRANCA, useExisting: ProvedorCobrancaEmMemoria },
  ],
  exports: [AssinaturaProfissionalService],
})
export class AssinaturaProfissionalModule implements OnModuleInit {
  /** Data de lançamento ilegível derruba a subida, em vez de falhar em cada operação dos profissionais. */
  onModuleInit(): void {
    lancamentoPublicoDoAmbiente();
  }
}
