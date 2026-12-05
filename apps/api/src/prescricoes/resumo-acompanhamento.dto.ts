import type {
  CargaDaSessao, EvolucaoDeCarga, ResumoDoAcompanhamento, UltimaSessaoDoAcompanhamento,
} from '@academia/contracts';
import { ApiProperty } from '@nestjs/swagger';

class UltimaSessaoDoAcompanhamentoDto implements UltimaSessaoDoAcompanhamento {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  nomeFicha!: string;

  @ApiProperty({ format: 'date-time' })
  concluidaEm!: string;
}

class CargaDaSessaoDto implements CargaDaSessao {
  @ApiProperty({ format: 'uuid' })
  sessaoId!: string;

  @ApiProperty({ format: 'date-time' })
  concluidaEm!: string;

  @ApiProperty()
  cargaMaximaKg!: number;
}

class EvolucaoDeCargaDto implements EvolucaoDeCarga {
  @ApiProperty()
  exercicioId!: string;

  @ApiProperty()
  nome!: string;

  @ApiProperty({ type: [CargaDaSessaoDto] })
  cargas!: CargaDaSessao[];
}

export class ResumoAcompanhamentoDto implements ResumoDoAcompanhamento {
  @ApiProperty({ type: 'integer', nullable: true, description: 'Dias de treino da última proposta semanal, quando houver.' })
  treinosPrevistos!: number | null;

  @ApiProperty({ type: 'integer', description: 'Sessões concluídas nas fichas do vínculo.' })
  treinosRealizados!: number;

  @ApiProperty({ type: UltimaSessaoDoAcompanhamentoDto, nullable: true })
  ultimaSessao!: UltimaSessaoDoAcompanhamento | null;

  @ApiProperty({ type: [EvolucaoDeCargaDto], description: 'Maior carga registrada por exercício e sessão, em ordem de conclusão.' })
  evolucao!: EvolucaoDeCarga[];
}
