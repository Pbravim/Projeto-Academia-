import type {
  ConsultaCadastroProfissional,
  EstadoCadastroProfissional,
  PedidoCadastroProfissional,
  ResultadoRevisaoProfissional,
  RevisarCadastroProfissional,
  SolicitarCadastroProfissional,
} from '@academia/contracts';
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsString, Length, Matches } from 'class-validator';

const digitoNoRegistroCref = /[0-9]/;
const resultadosRevisaoProfissional: ResultadoRevisaoProfissional[] = ['APROVADO', 'RECUSADO'];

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
}

export class PedidoCadastroProfissionalDto extends SolicitarCadastroProfissionalDto implements PedidoCadastroProfissional {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: ['PENDENTE', ...resultadosRevisaoProfissional] })
  estado!: EstadoCadastroProfissional;

  @ApiProperty({ format: 'date-time' })
  solicitadoEm!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  revisadoEm!: string | null;
}

export class ConsultaCadastroProfissionalDto implements ConsultaCadastroProfissional {
  @ApiProperty({ type: () => PedidoCadastroProfissionalDto, nullable: true })
  pedido!: PedidoCadastroProfissional | null;
}
