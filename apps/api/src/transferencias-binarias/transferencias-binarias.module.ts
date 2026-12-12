import { Module } from '@nestjs/common';

import { ANEXOS_SIMULTANEOS, anexosSimultaneosDoAmbiente, SemaforoAnexos } from './limites-transferencia';

/**
 * Uma instância do semáforo para todos os módulos que importam este: o orçamento de memória e a vaga por conta valem
 * para todas as rotas de arquivo binário que o usam.
 */
@Module({
  providers: [SemaforoAnexos, { provide: ANEXOS_SIMULTANEOS, useFactory: () => anexosSimultaneosDoAmbiente() }],
  exports: [SemaforoAnexos],
})
export class TransferenciasBinariasModule {}
