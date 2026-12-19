import type { ConsultaCotaProfissionalIa, MotivoRecusaCotaProfissionalIa } from '@academia/contracts';
import { ApiProperty } from '@nestjs/swagger';

const MOTIVOS_RECUSA: MotivoRecusaCotaProfissionalIa[] = ['sem-assinatura-vigente', 'sem-credito'];

export class ConsultaCotaProfissionalIaDto implements ConsultaCotaProfissionalIa {
  @ApiProperty({
    type: String, enum: MOTIVOS_RECUSA, nullable: true,
    description: 'Motivo pelo qual um pedido de IA seria recusado agora; nulo quando há crédito disponível.',
  })
  recusa!: MotivoRecusaCotaProfissionalIa | null;

  @ApiProperty({ type: 'integer', minimum: 0, description: 'Créditos de IA concedidos a cada período de vigência da assinatura.' })
  creditosPorPeriodo!: number;

  @ApiProperty({ type: 'integer', minimum: 0, description: 'Créditos disponíveis no período; operações em andamento já estão descontadas.' })
  saldo!: number;

  @ApiProperty({
    type: String, format: 'date-time', nullable: true,
    description: 'Fim do período vigente; nulo sem assinatura vigente. O saldo não passa para o período seguinte.',
  })
  periodoFim!: string | null;

  @ApiProperty({
    type: String, format: 'date-time', nullable: true,
    description: 'Data em que a cota renova; nula sem assinatura vigente ou com a renovação cancelada.',
  })
  proximaRenovacao!: string | null;
}
