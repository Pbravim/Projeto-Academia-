import type {
  DiaDaSemana, DiaPlanoAplicado, DiaPlanoConectado, DiaProposto, EnviarPropostaPlanoSemanal, PropostaPlanoSemanalRecebida,
} from '@academia/contracts';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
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

class IdentificarPropostaDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  vinculoId!: string;
}

export class EnviarPropostaPlanoSemanalDto extends IdentificarPropostaDto implements EnviarPropostaPlanoSemanal {
  @ApiProperty({ type: [DiaPropostoDto], minItems: 7, maxItems: 7 })
  @IsArray()
  @ArrayMinSize(7)
  @ArrayMaxSize(7)
  @ArrayUnique((item?: DiaPropostoDto) => item?.dia)
  @Type(() => DiaPropostoDto)
  @ValidateNested({ each: true })
  dias!: DiaPropostoDto[];
}

class DiaSubstitutoDto extends SelecionarDiaPropostaDto implements DiaProposto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  prescricaoId!: string;
}

export class EnviarSubstituicaoPlanoDto extends IdentificarPropostaDto implements EnviarPropostaPlanoSemanal {
  @ApiProperty({ format: 'uuid', description: 'Ficha indisponível do mesmo vínculo para a qual se sugere uma substituta.' })
  @IsUUID()
  substituiPrescricaoId!: string;

  @ApiProperty({ type: [DiaSubstitutoDto], minItems: 1, maxItems: 1 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1)
  @Type(() => DiaSubstitutoDto)
  @ValidateNested({ each: true })
  dias!: DiaSubstitutoDto[];
}

export class DiaPlanoConectadoDto extends DiaPropostoDto implements DiaPlanoConectado {
  @ApiProperty({ type: String, nullable: true })
  nome!: string | null;
}

export class DiaPlanoAplicadoDto extends DiaPlanoConectadoDto implements DiaPlanoAplicado {
  @ApiPropertyOptional({ format: 'uuid' })
  substituiPrescricaoId?: string;

  @ApiPropertyOptional({ type: 'integer', minimum: 1 })
  estadoRev?: number;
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

  @ApiPropertyOptional({ format: 'uuid' })
  substituiPrescricaoId?: string;

  @ApiProperty({ type: [DiaPlanoConectadoDto] })
  dias!: DiaPlanoConectadoDto[];
}
