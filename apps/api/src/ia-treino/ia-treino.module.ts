import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { CotaProfissionalIaModule } from '../cota-profissional-ia/cota-profissional-ia.module';
import { VinculoAcompanhamentoModule } from '../vinculos-acompanhamento/vinculo-acompanhamento.module';

import { GeracaoTreinoIaController } from './geracao-treino-ia.controller';
import { GeracaoTreinoIaService, TEMPO_LIMITE_IA, TEMPO_LIMITE_IA_MS } from './geracao-treino-ia.service';
import { PROVEDOR_IA_TREINO } from './provedor-ia-treino';
import { ProvedorIaTreinoEmMemoria } from './provedor-ia-treino-em-memoria';

/** Operações de IA do personal sobre treinos. A Avaliação de treino com IA (#136) entra aqui, na mesma porta. */
@Module({
  imports: [AuthModule, VinculoAcompanhamentoModule, CotaProfissionalIaModule],
  controllers: [GeracaoTreinoIaController],
  providers: [
    GeracaoTreinoIaService,
    ProvedorIaTreinoEmMemoria,
    // Trocar por aqui quando o provedor e o modelo de IA forem escolhidos.
    { provide: PROVEDOR_IA_TREINO, useExisting: ProvedorIaTreinoEmMemoria },
    { provide: TEMPO_LIMITE_IA, useValue: TEMPO_LIMITE_IA_MS },
  ],
})
export class IaTreinoModule {}
