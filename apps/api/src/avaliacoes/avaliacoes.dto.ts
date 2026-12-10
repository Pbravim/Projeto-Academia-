import type { Avaliacao, CircunferenciaAvaliacao, CorrigirAvaliacao, FotoAvaliacao, RevisaoAvaliacao, SalvarAvaliacao, TesteAvaliacao } from '@academia/contracts';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsInt, IsISO8601, IsNumber, IsObject, IsPositive, IsString, IsUUID, Length,
  Matches, Max, MaxLength, Min, ValidateIf, ValidateNested,
} from 'class-validator';

const dataCalendario = /^(?!0000)\d{4}-\d{2}-\d{2}$/;
const trim = Transform(({ value }) => typeof value === 'string' ? value.trim() : value);
const opcional = ValidateIf((_objeto, valor: unknown) => valor !== undefined);
const medida = { type: Number, minimum: 0, exclusiveMinimum: true };
const numero = IsNumber({ allowNaN: false, allowInfinity: false });
const positiva = IsPositive();

export class CircunferenciaAvaliacaoDto implements CircunferenciaAvaliacao {
  @ApiProperty({ minLength: 1, maxLength: 100 })
  @trim
  @IsString()
  @Length(1, 100)
  nome!: string;

  @ApiProperty(medida)
  @numero
  @positiva
  valorCm!: number;
}

export class TesteAvaliacaoDto implements TesteAvaliacao {
  @ApiProperty({ minLength: 1, maxLength: 100 })
  @trim
  @IsString()
  @Length(1, 100)
  nome!: string;

  @ApiProperty({ minLength: 1, maxLength: 200 })
  @trim
  @IsString()
  @Length(1, 200)
  resultado!: string;

  @ApiProperty({ minLength: 1, maxLength: 40 })
  @trim
  @IsString()
  @Length(1, 40)
  unidade!: string;
}

export class SalvarAvaliacaoDto implements SalvarAvaliacao {
  @ApiProperty({ format: 'date', pattern: dataCalendario.source, example: '2026-11-25' })
  @Matches(dataCalendario)
  @IsISO8601({ strict: true })
  data!: string;

  @ApiPropertyOptional({ maxLength: 4000 })
  @opcional
  @trim
  @IsString()
  @MaxLength(4000)
  objetivos?: string;

  @ApiPropertyOptional({ maxLength: 4000 })
  @opcional
  @trim
  @IsString()
  @MaxLength(4000)
  experiencia?: string;

  @ApiPropertyOptional({ maxLength: 4000 })
  @opcional
  @trim
  @IsString()
  @MaxLength(4000)
  limitacoes?: string;

  @ApiPropertyOptional({ maxLength: 4000 })
  @opcional
  @trim
  @IsString()
  @MaxLength(4000)
  observacoes?: string;

  @ApiPropertyOptional(medida)
  @opcional
  @numero
  @positiva
  pesoKg?: number;

  @ApiPropertyOptional(medida)
  @opcional
  @numero
  @positiva
  alturaCm?: number;

  @ApiPropertyOptional({ type: [CircunferenciaAvaliacaoDto], maxItems: 30 })
  @opcional
  @IsArray()
  @ArrayMaxSize(30)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => CircunferenciaAvaliacaoDto)
  circunferencias?: CircunferenciaAvaliacaoDto[];

  @ApiPropertyOptional({ type: [TesteAvaliacaoDto], maxItems: 30 })
  @opcional
  @IsArray()
  @ArrayMaxSize(30)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => TesteAvaliacaoDto)
  testes?: TesteAvaliacaoDto[];
}

export class AvaliacaoDto extends SalvarAvaliacaoDto implements Avaliacao {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  vinculoId!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  publicadaEm!: string | null;

  @ApiProperty({ minimum: 1, maximum: 2147483647 })
  revisao!: number;

  @ApiPropertyOptional()
  correcaoNaoVista?: boolean;

  @ApiProperty({ type: () => FotoAvaliacaoDto, isArray: true })
  fotos!: FotoAvaliacaoDto[];
}

export class CorrigirAvaliacaoDto implements CorrigirAvaliacao {
  @ApiProperty({ minimum: 1, maximum: 2147483647 })
  @IsInt() @Min(1) @Max(2147483647)
  revisaoBase!: number;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  tentativaId!: string;

  @ApiPropertyOptional({ maxLength: 4000 })
  @opcional @trim @IsString() @MaxLength(4000)
  objetivos?: string;

  @ApiPropertyOptional({ maxLength: 4000 })
  @opcional @trim @IsString() @MaxLength(4000)
  experiencia?: string;

  @ApiPropertyOptional({ maxLength: 4000 })
  @opcional @trim @IsString() @MaxLength(4000)
  limitacoes?: string;

  @ApiPropertyOptional({ maxLength: 4000 })
  @opcional @trim @IsString() @MaxLength(4000)
  observacoes?: string;

  @ApiPropertyOptional(medida)
  @opcional @numero @positiva
  pesoKg?: number;

  @ApiPropertyOptional(medida)
  @opcional @numero @positiva
  alturaCm?: number;

  @ApiPropertyOptional({ type: [CircunferenciaAvaliacaoDto], maxItems: 30 })
  @opcional @IsArray() @ArrayMaxSize(30) @IsObject({ each: true })
  @ValidateNested({ each: true }) @Type(() => CircunferenciaAvaliacaoDto)
  circunferencias?: CircunferenciaAvaliacaoDto[];

  @ApiPropertyOptional({ type: [TesteAvaliacaoDto], maxItems: 30 })
  @opcional @IsArray() @ArrayMaxSize(30) @IsObject({ each: true })
  @ValidateNested({ each: true }) @Type(() => TesteAvaliacaoDto)
  testes?: TesteAvaliacaoDto[];
}

export class RevisaoAvaliacaoDto implements RevisaoAvaliacao {
  @ApiProperty({ minimum: 1 }) revisao!: number;
  @ApiProperty({ format: 'date' }) data!: string;
  @ApiPropertyOptional({ maxLength: 4000 }) objetivos?: string;
  @ApiPropertyOptional({ maxLength: 4000 }) experiencia?: string;
  @ApiPropertyOptional({ maxLength: 4000 }) limitacoes?: string;
  @ApiPropertyOptional({ maxLength: 4000 }) observacoes?: string;
  @ApiPropertyOptional() pesoKg?: number;
  @ApiPropertyOptional() alturaCm?: number;
  @ApiProperty({ type: [CircunferenciaAvaliacaoDto] }) circunferencias!: CircunferenciaAvaliacaoDto[];
  @ApiProperty({ type: [TesteAvaliacaoDto] }) testes!: TesteAvaliacaoDto[];
  @ApiProperty({ format: 'date-time' }) publicadaEm!: string;
  @ApiProperty({ format: 'date-time' }) corrigidaEm!: string;
  @ApiProperty({ type: () => FotoAvaliacaoDto, isArray: true }) fotos!: FotoAvaliacaoDto[];
}

export class MarcarAvaliacaoVistaDto {
  @ApiProperty({ minimum: 1, maximum: 2147483647 })
  @IsInt() @Min(1) @Max(2147483647)
  revisao!: number;
}

export class FotoAvaliacaoDto implements FotoAvaliacao {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: ['image/jpeg', 'image/png'] })
  tipo!: 'image/jpeg' | 'image/png';

  @ApiProperty({ type: Number, minimum: 1, maximum: 20971520 })
  tamanho!: number;
}

export class FotoAvaliacaoRecebidaDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;
}

export const erroAvaliacaoSchema = {
  type: 'object',
  required: ['statusCode', 'message'],
  properties: {
    statusCode: { type: 'integer' },
    message: { oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] },
    error: { type: 'string' },
  },
};
