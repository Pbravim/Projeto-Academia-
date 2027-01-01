import type {
  ArquivarPrescricao, AtualizarPrescricao,
  ConcluirSessaoPrescrita,
  DetalhesExercicioPrescrito,
  ExercicioDePrescricao,
  IdentidadePrescricao,
  IniciarSessaoPrescrita,
  MetodoPrescrito,
  ParametrosPrescricao,
  PrescricaoRecebida,
  PublicarPrescricao,
  RecomendacaoPrescrita,
  RegistroExercicioPrescrito,
  SessaoPrescritaRecebida,
  SincronizarSessaoPrescrita,
  TipoExercicioPrescrito,
  VinculoPublicavel,
} from '@academia/contracts';
import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsNumber, IsString,
  IsUUID, Length, Matches, Max, MaxLength, Min, ValidateIf, ValidateNested,
} from 'class-validator';

import { tiposPrescritos } from './prescricao-catalogo';
import { dataDaFicha } from './prescricao-dados';
import { metodosPrescritos } from './prescricao-recomendacoes';

export class IdentidadePrescricaoDto implements IdentidadePrescricao {
  @ApiProperty({ type: String })
  id!: string;

  @ApiProperty({ type: String })
  nome!: string;
}

export class VinculoPublicavelDto implements VinculoPublicavel {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: IdentidadePrescricaoDto })
  aluno!: IdentidadePrescricaoDto;

  @ApiProperty({ format: 'email' })
  emailAluno!: string;

  @ApiPropertyOptional({ enum: [true], description: 'O vínculo está em Modo de consulta pela redução do limite de alunos ativos: não recebe ficha nova.' })
  emConsulta?: true;
}

export class ParametrosPrescricaoDto implements ParametrosPrescricao {
  @ApiPropertyOptional({ type: 'integer', minimum: 1, maximum: 9999 })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(9999)
  series?: number;

  @ApiPropertyOptional({ type: 'integer', minimum: 1, maximum: 9999 })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(9999)
  repeticoes?: number;

  @ApiPropertyOptional({ type: 'integer', minimum: 2, maximum: 9999, description: 'Teto da faixa de repetições; exige `repeticoes` e é maior que ele.' })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsInt()
  @Min(2)
  @Max(9999)
  repeticoesMax?: number;

  @ApiPropertyOptional({ enum: metodosPrescritos, description: 'Ausente = execução normal.' })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsIn(metodosPrescritos)
  metodo?: MetodoPrescrito;

  @ApiPropertyOptional({ type: 'integer', minimum: 1, maximum: 50, description: 'Exercícios vizinhos com o mesmo número formam um bi-set, tri-set ou circuito.' })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(50)
  grupo?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 9999 })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsNumber()
  @Min(0)
  @Max(9999)
  cargaKg?: number;

  @ApiPropertyOptional({ type: 'integer', minimum: 1, maximum: 86400 })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(86400)
  duracaoSegundos?: number;

  @ApiPropertyOptional({ type: 'integer', minimum: 0, maximum: 86400 })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(86400)
  descansoSegundos?: number;
}

export class RecomendacaoPrescritaDto extends ParametrosPrescricaoDto implements RecomendacaoPrescrita {
  @ApiProperty({ minLength: 1, maxLength: 120 })
  @Length(1, 120)
  exercicioId!: string;
}

export class ExercicioDePrescricaoDto extends IdentidadePrescricaoDto implements ExercicioDePrescricao {
  @ApiProperty({ enum: tiposPrescritos })
  tipo!: TipoExercicioPrescrito;

  @ApiPropertyOptional({ type: ParametrosPrescricaoDto })
  recomendacao?: ParametrosPrescricaoDto;

  @ApiPropertyOptional({ type: Boolean })
  proprio?: boolean;

  @ApiPropertyOptional({ maxLength: 2000 })
  instrucoes?: string;

  @ApiPropertyOptional({ type: Boolean })
  temMidia?: boolean;
}

export class DetalhesExercicioPrescritoDto implements DetalhesExercicioPrescrito {
  @ApiProperty({ minLength: 1, maxLength: 120 })
  @Length(1, 120)
  exercicioId!: string;

  @ApiPropertyOptional({ maxLength: 2000 })
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString()
  @Length(1, 2000)
  instrucoes?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsUUID()
  midiaId?: string;
}

const mantemAnterior = 'Numa versão nova, ausente mantém o valor da versão anterior; `null` tira o valor.';
const comValor = ValidateIf((_, value: unknown) => value !== undefined && value !== null);
const dataOpcional = { type: String, format: 'date', pattern: dataDaFicha.source, nullable: true };

export class PublicarPrescricaoDto implements PublicarPrescricao {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  vinculoId!: string;

  @ApiProperty({ minLength: 1, maxLength: 120 })
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @Length(1, 120)
  nome!: string;

  @ApiProperty({ type: 'array', items: { type: 'string', minLength: 1, maxLength: 120 }, minItems: 1, maxItems: 50, uniqueItems: true })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @Length(1, 120, { each: true })
  @ArrayUnique()
  exercicioIds!: string[];

  @ApiPropertyOptional({ type: [RecomendacaoPrescritaDto], maxItems: 50 })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(50)
  @Type(() => RecomendacaoPrescritaDto)
  @ValidateNested({ each: true })
  recomendacoes?: RecomendacaoPrescritaDto[];

  @ApiPropertyOptional({ type: [DetalhesExercicioPrescritoDto], maxItems: 50 })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(50)
  @Type(() => DetalhesExercicioPrescritoDto)
  @ValidateNested({ each: true })
  detalhesExercicios?: DetalhesExercicioPrescritoDto[];

  @ApiPropertyOptional({ type: String, maxLength: 300, nullable: true, description: `Para que serve a ficha. ${mantemAnterior}` })
  @Transform(({ value }) => typeof value === 'string' ? value.trim() || null : value)
  @comValor
  @IsString()
  @MaxLength(300)
  objetivo?: string | null;

  @ApiPropertyOptional({ ...dataOpcional, description: `Primeiro dia da ficha. ${mantemAnterior}` })
  @comValor
  @Matches(dataDaFicha)
  @IsISO8601({ strict: true })
  vigenciaInicio?: string | null;

  @ApiPropertyOptional({ ...dataOpcional, description: `Último dia da ficha, nunca antes do início. ${mantemAnterior}` })
  @comValor
  @Matches(dataDaFicha)
  @IsISO8601({ strict: true })
  vigenciaFim?: string | null;
}

export class PrescricaoRecebidaDto implements PrescricaoRecebida {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  vinculoId!: string;

  @ApiProperty({ type: IdentidadePrescricaoDto })
  autor!: IdentidadePrescricaoDto;

  @ApiProperty({ type: IdentidadePrescricaoDto })
  aluno!: IdentidadePrescricaoDto;

  @ApiProperty({ type: String })
  nome!: string;

  @ApiProperty({ type: 'integer', minimum: 1 })
  versao!: number;

  @ApiProperty({ format: 'date-time' })
  publicadaEm!: string;

  @ApiPropertyOptional({ type: String, maxLength: 300 })
  objetivo?: string;

  @ApiPropertyOptional({ type: String, format: 'date' })
  vigenciaInicio?: string;

  @ApiPropertyOptional({ type: String, format: 'date' })
  vigenciaFim?: string;

  @ApiProperty({ type: [ExercicioDePrescricaoDto] })
  exercicios!: ExercicioDePrescricaoDto[];

  @ApiPropertyOptional({ type: Boolean })
  arquivada?: boolean;

  @ApiPropertyOptional({ type: 'integer', minimum: 0 })
  estadoRev?: number;

  @ApiPropertyOptional({ format: 'date-time' })
  retiradaEm?: string;
}

export class AtualizarPrescricaoDto extends OmitType(PublicarPrescricaoDto, ['id', 'vinculoId'] as const) implements AtualizarPrescricao {
  @ApiProperty({ type: 'integer', minimum: 1, maximum: 2147483646 })
  @IsInt()
  @Min(1)
  @Max(2147483646)
  versaoBase!: number;
}

export class ArquivarPrescricaoDto implements ArquivarPrescricao {
  @ApiProperty({ type: Boolean })
  @IsBoolean()
  arquivada!: boolean;
}

export class IniciarSessaoPrescritaDto implements IniciarSessaoPrescrita {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;

  @ApiPropertyOptional({ type: 'integer', minimum: 1, maximum: 2147483647 })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  versao?: number;

  @ApiPropertyOptional({ format: 'date-time' })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsISO8601({ strict: true })
  iniciadaEm?: string;
}

export class RegistroExercicioPrescritoDto implements RegistroExercicioPrescrito {
  @ApiProperty({ minLength: 1, maxLength: 120 })
  @Length(1, 120)
  exercicioId!: string;

  @ApiPropertyOptional({ type: 'integer', minimum: 1, maximum: 9999 })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(9999)
  repeticoes?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 9999 })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsNumber()
  @Min(0)
  @Max(9999)
  cargaKg?: number;

  @ApiPropertyOptional({ type: 'integer', minimum: 1, maximum: 86400 })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(86400)
  duracaoSegundos?: number;
}

export class ConcluirSessaoPrescritaDto implements ConcluirSessaoPrescrita {
  @ApiProperty({ type: [RegistroExercicioPrescritoDto], minItems: 1, maxItems: 300 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(300)
  @Type(() => RegistroExercicioPrescritoDto)
  @ValidateNested({ each: true })
  registros!: RegistroExercicioPrescritoDto[];
}

export class SincronizarSessaoPrescritaDto extends ConcluirSessaoPrescritaDto implements SincronizarSessaoPrescrita {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: 2147483647 })
  @IsInt()
  @Min(1)
  @Max(2147483647)
  versao!: number;

  @ApiProperty({ format: 'date-time' })
  @IsISO8601({ strict: true })
  iniciadaEm!: string;

  @ApiProperty({ format: 'date-time' })
  @IsISO8601({ strict: true })
  concluidaEm!: string;
}

export class SessaoPrescritaRecebidaDto implements SessaoPrescritaRecebida {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: PrescricaoRecebidaDto })
  ficha!: PrescricaoRecebidaDto;

  @ApiProperty({ format: 'date-time' })
  iniciadaEm!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  concluidaEm!: string | null;

  @ApiProperty({ type: [RegistroExercicioPrescritoDto] })
  registros!: RegistroExercicioPrescritoDto[];
}

export class BuscaCatalogoDto {
  @ApiPropertyOptional({ type: String, maxLength: 120, default: '' })
  @IsString()
  @MaxLength(120)
  busca: string = '';
}

export const erroPrescricaoSchema = {
  type: 'object',
  required: ['statusCode', 'message'],
  properties: {
    statusCode: { type: 'integer' },
    message: { oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] },
    error: { type: 'string' },
  },
};
