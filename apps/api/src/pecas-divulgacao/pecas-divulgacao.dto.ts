import type { AprovarCanaisPecaDivulgacao, CriarPecaDivulgacao, PecaDivulgacao } from '@academia/contracts';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CriarPecaDivulgacaoDto implements CriarPecaDivulgacao {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  vinculoId!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(120)
  exercicioId!: string;

  @ApiProperty({ required: false, maxLength: 80, description: 'Rótulo seguro obrigatório para exercício personalizado.' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  tituloDivulgacao?: string;

  @ApiProperty({ format: 'date', example: '2026-01-01' })
  @IsDateString({ strict: true })
  inicio!: string;

  @ApiProperty({ format: 'date', example: '2026-01-31' })
  @IsDateString({ strict: true })
  fim!: string;

  @ApiProperty({ type: [String], minItems: 1, maxItems: 8, example: ['Site pessoal', 'Instagram'] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(8)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  canais!: string[];
}

export class CanaisPecaDivulgacaoDto implements AprovarCanaisPecaDivulgacao {
  @ApiProperty({ type: [String], minItems: 1, maxItems: 8 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(8)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  canais!: string[];
}

class CanalPecaDivulgacaoDto {
  @ApiProperty() nome!: string;
  @ApiProperty({ enum: ['pendente', 'aceito'] }) estado!: 'pendente' | 'aceito';
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) aceitoEm!: string | null;
}

class CargaPecaDivulgacaoDto {
  @ApiProperty({ format: 'date' }) data!: string;
  @ApiProperty({ minimum: 0 }) cargaMaximaKg!: number;
}

class SnapshotPecaDivulgacaoDto {
  @ApiProperty() exercicio!: string;
  @ApiProperty({ format: 'date' }) inicio!: string;
  @ApiProperty({ format: 'date' }) fim!: string;
  @ApiProperty({ type: [CargaPecaDivulgacaoDto] }) cargas!: CargaPecaDivulgacaoDto[];
}

export class PecaDivulgacaoDto implements PecaDivulgacao {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ type: [CanalPecaDivulgacaoDto] }) canais!: CanalPecaDivulgacaoDto[];
  @ApiProperty({ type: SnapshotPecaDivulgacaoDto }) snapshot!: SnapshotPecaDivulgacaoDto;
  @ApiProperty({ format: 'date-time' }) criadaEm!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) revogadaEm!: string | null;
  @ApiPropertyOptional({
    enum: [true],
    description: 'Só na lista do personal: o vínculo ativo da peça está em Modo de consulta pela redução do limite de alunos ativos; '
      + 'propor canais é recusado com `VINCULO_EM_CONSULTA`.',
  })
  emConsulta?: true;
}
