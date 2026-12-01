import type {
  DiaDaSemana, DiaPlanoConectado, DiaProposto, EnviarPropostaPlanoSemanal, PropostaPlanoSemanalRecebida,
} from '@academia/contracts';
import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsUUID, ValidateIf, ValidateNested } from 'class-validator';

const dias: DiaDaSemana[] = ['seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'];

export class SelecionarDiaPropostaDto {
  @ApiProperty({ enum: dias })
  @IsIn(dias)
  dia!: DiaDaSemana;
}

export class DiaPropostoDto extends SelecionarDiaPropostaDto implements DiaProposto {
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  @ValidateIf((_, valor: unknown) => valor !== null)
  @IsUUID()
  prescricaoId!: string | null;
}

export class EnviarPropostaPlanoSemanalDto implements EnviarPropostaPlanoSemanal {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  vinculoId!: string;

  @ApiProperty({ type: [DiaPropostoDto], minItems: 7, maxItems: 7 })
  @IsArray()
  @ArrayMinSize(7)
  @ArrayMaxSize(7)
  @ArrayUnique((item?: DiaPropostoDto) => item?.dia)
  @Type(() => DiaPropostoDto)
  @ValidateNested({ each: true })
  dias!: DiaPropostoDto[];
}

export class DiaPlanoConectadoDto extends DiaPropostoDto implements DiaPlanoConectado {
  @ApiProperty({ type: String, nullable: true })
  nome!: string | null;
}

export class PropostaPlanoSemanalRecebidaDto implements PropostaPlanoSemanalRecebida {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  vinculoId!: string;

  @ApiProperty()
  nomePersonal!: string;

  @ApiProperty({ format: 'date-time' })
  enviadaEm!: string;

  @ApiProperty({ type: [DiaPlanoConectadoDto] })
  dias!: DiaPlanoConectadoDto[];
}
