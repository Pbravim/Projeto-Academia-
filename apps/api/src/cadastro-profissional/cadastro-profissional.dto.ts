import type {
  ConsultaCadastroProfissional,
  EstadoCadastroProfissional,
  FilaRevalidacaoCref,
  PedidoCadastroProfissional,
  ReapresentarCadastroProfissional,
  ResultadoRevisaoProfissional,
  RevisarCadastroProfissional,
  SolicitarCadastroProfissional,
} from '@academia/contracts';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsString, Length, Matches, Max, Min, ValidateIf } from 'class-validator';

const digitoNoRegistroCref = /[0-9]/;
const resultadosRevisaoProfissional: ResultadoRevisaoProfissional[] = ['APROVADO', 'RECUSADO', 'DEVOLVIDO', 'CIP_SOLICITADA'];
const maxRodada = 2147483647;

function trim({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class SolicitarCadastroProfissionalDto implements SolicitarCadastroProfissional {
  @ApiProperty({ minLength: 2, maxLength: 160 })
  @Transform(trim)
  @IsString()
  @Length(2, 160)
  nome!: string;

  @ApiProperty({ minLength: 1, maxLength: 40, pattern: digitoNoRegistroCref.source })
  @Transform(trim)
  @IsString()
  @Length(1, 40)
  @Matches(digitoNoRegistroCref)
  numeroRegistro!: string;

  @ApiProperty({ minLength: 2, maxLength: 100 })
  @Transform(trim)
  @IsString()
  @Length(2, 100)
  conselhoRegional!: string;
}

export class RevisarCadastroProfissionalDto implements RevisarCadastroProfissional {
  @ApiProperty({ enum: resultadosRevisaoProfissional })
  @IsIn(resultadosRevisaoProfissional)
  resultado!: ResultadoRevisaoProfissional;

  @ApiPropertyOptional({ minLength: 1, maxLength: 500, description: 'Obrigatório em DEVOLVIDO e CIP_SOLICITADA.' })
  @Transform(trim)
  @ValidateIf(({ resultado, motivo }: RevisarCadastroProfissional) =>
    motivo !== undefined || resultado === 'DEVOLVIDO' || resultado === 'CIP_SOLICITADA')
  @IsString()
  @Length(1, 500)
  motivo?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: maxRodada, description: 'Obrigatório a partir da segunda rodada.' })
  @ValidateIf((_dados, valor: unknown) => valor !== undefined)
  @IsInt()
  @Min(1)
  @Max(maxRodada)
  rodada?: number;

  @ApiPropertyOptional({ type: String, format: 'date', description: 'Data da CIP analisada. Obrigatória em APROVADO.' })
  @ValidateIf((_dados, valor: unknown) => valor !== undefined)
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  validadeCip?: string;
}

export class ReapresentarCadastroProfissionalDto extends SolicitarCadastroProfissionalDto implements ReapresentarCadastroProfissional {
  @ApiProperty({ minimum: 1, maximum: maxRodada })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && /^[1-9][0-9]*$/.test(value) ? Number(value) : value)
  @IsInt()
  @Min(1)
  @Max(maxRodada)
  rodada!: number;
}

export class PedidoCadastroProfissionalDto extends SolicitarCadastroProfissionalDto implements PedidoCadastroProfissional {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: ['PENDENTE', 'ENCERRADO', ...resultadosRevisaoProfissional] })
  estado!: EstadoCadastroProfissional;

  @ApiProperty({ format: 'date-time' })
  solicitadoEm!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  revisadoEm!: string | null;

  @ApiPropertyOptional({ maxLength: 500 })
  motivo?: string;

  @ApiPropertyOptional({ minimum: 2, description: 'A primeira rodada é representada pela ausência do campo.' })
  rodada?: number;

  @ApiPropertyOptional({ description: 'Presente quando a CIP está disponível.' })
  temCip?: boolean;

  @ApiPropertyOptional({ format: 'date-time' })
  encerradoEm?: string;

  @ApiPropertyOptional({ enum: ['CONSULTA', 'ATENDIMENTO'] })
  acessoProfissional?: PedidoCadastroProfissional['acessoProfissional'];

  @ApiPropertyOptional({ type: String, format: 'date' })
  validadeCip?: string;

  @ApiPropertyOptional({ type: String, format: 'date' })
  revisaoAnualEm?: string;

  @ApiPropertyOptional({ enum: ['SEM_VALIDADE', 'VENCIMENTO', 'ANUAL'] })
  motivoRevalidacao?: PedidoCadastroProfissional['motivoRevalidacao'];
}

export class FilaRevalidacaoCrefDto implements FilaRevalidacaoCref {
  @ApiProperty({ type: [PedidoCadastroProfissionalDto] })
  pedidos!: PedidoCadastroProfissional[];

  @ApiPropertyOptional({ format: 'uuid' })
  proximoCursor?: string;
}

export class ConsultaCadastroProfissionalDto implements ConsultaCadastroProfissional {
  @ApiProperty({ type: () => PedidoCadastroProfissionalDto, nullable: true })
  pedido!: PedidoCadastroProfissional | null;
}
