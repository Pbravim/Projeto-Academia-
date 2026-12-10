import type {
  ConfiguracaoCompartilhamentoSessoes, ConfiguracaoRetornoSessoes, PaginaSessoesCompartilhadas, SessaoCompartilhada,
} from '@academia/contracts';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsString, MaxLength } from 'class-validator';

export class ErroCompartilhamentoDto {
  @ApiProperty({ oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] })
  message!: string | string[];

  @ApiProperty() error!: string;
  @ApiProperty() statusCode!: number;
}

export class ConfiguracaoCompartilhamentoDto {
  @ApiProperty({ example: '2026-03-01', format: 'date' })
  @IsDateString({ strict: true }) inicio!: string;

  @ApiProperty({ example: '2026-03-31', format: 'date' })
  @IsDateString({ strict: true }) fim!: string;

  @ApiProperty({ example: 'America/Sao_Paulo', maxLength: 100 })
  @IsString() @MaxLength(100) fuso!: string;
}

export class ConfiguracaoCompartilhamentoResponseDto implements ConfiguracaoCompartilhamentoSessoes {
  @ApiProperty({ format: 'date' }) inicio!: string;
  @ApiProperty({ format: 'date' }) fim!: string;
  @ApiProperty() fuso!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) revogadoEm!: string | null;
}

export class ConfiguracaoRetornoSessoesResponseDto implements ConfiguracaoRetornoSessoes {
  @ApiProperty({ minimum: 0, description: 'Sessões anteriores do mesmo personal autorizadas no aceite.' }) quantidade!: number;
  @ApiProperty({ format: 'date-time' }) concedidoEm!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) revogadoEm!: string | null;
}

type ExercicioCompartilhado = SessaoCompartilhada['exercicios'][number];
type RegistroCompartilhado = SessaoCompartilhada['registros'][number];

export class ExercicioCompartilhadoDto implements ExercicioCompartilhado {
  @ApiProperty() exercicioId!: string;
  @ApiProperty() nome!: string;
}

export class RegistroCompartilhadoDto implements RegistroCompartilhado {
  @ApiProperty() exercicioId!: string;
  @ApiProperty({ type: Number, nullable: true }) repeticoes!: number | null;
  @ApiProperty({ type: Number, nullable: true }) cargaKg!: number | null;
  @ApiProperty({ type: Number, nullable: true }) duracaoSegundos!: number | null;
}

export class SessaoCompartilhadaDto implements SessaoCompartilhada {
  @ApiProperty() id!: string;
  @ApiProperty({ format: 'date-time' }) concluidaEm!: string;
  @ApiProperty() nomeFicha!: string;
  @ApiProperty({ type: [ExercicioCompartilhadoDto] }) exercicios!: SessaoCompartilhada['exercicios'];
  @ApiProperty({ type: [RegistroCompartilhadoDto] }) registros!: SessaoCompartilhada['registros'];
}

export class PaginaSessoesCompartilhadasDto implements PaginaSessoesCompartilhadas {
  @ApiProperty() autorizado!: boolean;
  @ApiProperty({ type: ConfiguracaoCompartilhamentoResponseDto, nullable: true }) periodo!: ConfiguracaoCompartilhamentoSessoes | null;
  @ApiProperty({ type: ConfiguracaoRetornoSessoesResponseDto, nullable: true }) retorno!: ConfiguracaoRetornoSessoes | null;
  @ApiProperty({ type: [SessaoCompartilhadaDto] }) sessoes!: SessaoCompartilhada[];
  @ApiPropertyOptional({ type: String, nullable: true }) proximoCursor!: string | null;
}
