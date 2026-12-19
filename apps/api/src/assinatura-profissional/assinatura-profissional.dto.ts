import type {
  ConsultaAssinaturaProfissional,
  EstadoAssinaturaProfissional,
  ItemOfertaAssinaturaProfissional,
  OfertaAssinaturaProfissional,
  PeriodicidadeAssinaturaProfissional,
} from '@academia/contracts';
import { ApiProperty } from '@nestjs/swagger';

const ESTADOS: EstadoAssinaturaProfissional[] = ['sem-assinatura', 'ativa', 'cancelada', 'expirada'];
const PERIODICIDADES: PeriodicidadeAssinaturaProfissional[] = ['mensal'];

export class ItemOfertaAssinaturaProfissionalDto implements ItemOfertaAssinaturaProfissional {
  @ApiProperty({ type: 'integer', minimum: 0, description: 'Preço por período, em centavos da moeda da oferta.' })
  precoCentavos!: number;

  @ApiProperty({ type: 'integer', minimum: 0, description: 'Vagas de alunos ativos concedidas.' })
  vagas!: number;
}

export class OfertaAssinaturaProfissionalDto implements OfertaAssinaturaProfissional {
  @ApiProperty({ example: 'BRL', description: 'Código ISO 4217.' })
  moeda!: string;

  @ApiProperty({ enum: PERIODICIDADES })
  periodicidade!: PeriodicidadeAssinaturaProfissional;

  @ApiProperty({ type: () => ItemOfertaAssinaturaProfissionalDto })
  assinatura!: ItemOfertaAssinaturaProfissionalDto;

  @ApiProperty({ type: () => ItemOfertaAssinaturaProfissionalDto })
  blocoAdicional!: ItemOfertaAssinaturaProfissionalDto;
}

export class ConsultaAssinaturaProfissionalDto implements ConsultaAssinaturaProfissional {
  @ApiProperty({ enum: ESTADOS })
  estado!: EstadoAssinaturaProfissional;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  vigenciaInicio!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  vigenciaFim!: string | null;

  @ApiProperty({ type: 'integer', nullable: true, description: 'Limite de alunos ativos em vigor; nulo sem cadastro profissional.' })
  limiteAlunosAtivos!: number | null;

  @ApiProperty({ type: 'integer', minimum: 0 })
  vinculosAtivos!: number;

  @ApiProperty({ type: () => OfertaAssinaturaProfissionalDto })
  oferta!: OfertaAssinaturaProfissionalDto;
}

export class ErroAssinaturaProfissionalDto {
  @ApiProperty()
  statusCode!: number;

  @ApiProperty()
  message!: string;
}
