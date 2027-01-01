import type {
  Avaliacao, CircunferenciaAvaliacao, ComposicaoAvaliacao, CorrigirAvaliacao, FotoAvaliacao, GorduraAvaliacao, PoseFotoAvaliacao,
  RevisaoAvaliacao, SalvarAvaliacao, SexoAvaliacao, TesteAvaliacao,
} from '@academia/contracts';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsIn, IsInt, IsISO8601, IsNumber, IsObject, IsPositive, IsString, IsUUID, Length,
  Matches, Max, MaxLength, Min, ValidateIf, ValidateNested,
} from 'class-validator';

import { LIMITE_DOBRA_MM, POSES_FOTO_AVALIACAO } from './composicao-avaliacao';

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

const dobra = { type: Number, minimum: 0, exclusiveMinimum: true, maximum: LIMITE_DOBRA_MM, description: 'Milímetros.' };

export class DobrasAvaliacaoDto implements NonNullable<ComposicaoAvaliacao['dobrasMm']> {
  @ApiPropertyOptional(dobra)
  @opcional @numero @positiva @Max(LIMITE_DOBRA_MM)
  peito?: number;

  @ApiPropertyOptional(dobra)
  @opcional @numero @positiva @Max(LIMITE_DOBRA_MM)
  axilar_media?: number;

  @ApiPropertyOptional(dobra)
  @opcional @numero @positiva @Max(LIMITE_DOBRA_MM)
  triceps?: number;

  @ApiPropertyOptional(dobra)
  @opcional @numero @positiva @Max(LIMITE_DOBRA_MM)
  subescapular?: number;

  @ApiPropertyOptional(dobra)
  @opcional @numero @positiva @Max(LIMITE_DOBRA_MM)
  abdomen?: number;

  @ApiPropertyOptional(dobra)
  @opcional @numero @positiva @Max(LIMITE_DOBRA_MM)
  supra_iliaca?: number;

  @ApiPropertyOptional(dobra)
  @opcional @numero @positiva @Max(LIMITE_DOBRA_MM)
  coxa?: number;
}

export class ComposicaoAvaliacaoDto implements ComposicaoAvaliacao {
  @ApiPropertyOptional({ type: DobrasAvaliacaoDto })
  @opcional @IsObject() @ValidateNested() @Type(() => DobrasAvaliacaoDto)
  dobrasMm?: DobrasAvaliacaoDto;

  @ApiPropertyOptional({ enum: ['masculino', 'feminino'] })
  @opcional @IsIn(['masculino', 'feminino'])
  sexo?: SexoAvaliacao;

  @ApiPropertyOptional({ format: 'date', pattern: dataCalendario.source, example: '1990-05-17' })
  @opcional @Matches(dataCalendario) @IsISO8601({ strict: true })
  nascimento?: string;
}

export class GorduraAvaliacaoDto implements GorduraAvaliacao {
  @ApiProperty({ minimum: 2, maximum: 70 }) percentual!: number;
  @ApiProperty({ enum: ['jp7', 'jp3'] }) protocolo!: 'jp7' | 'jp3';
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

  @ApiPropertyOptional({ type: ComposicaoAvaliacaoDto })
  @opcional @IsObject() @ValidateNested() @Type(() => ComposicaoAvaliacaoDto)
  composicao?: ComposicaoAvaliacaoDto;

  @ApiPropertyOptional({
    minimum: 1, maximum: 2147483647,
    description: 'Draft only. Response: stored draft version. Request (optional): version the edit started from; a stale version gets 409.',
  })
  @opcional @IsInt() @Min(1) @Max(2147483647)
  versaoDoRascunho?: number;
}

export class AvaliacaoDto extends SalvarAvaliacaoDto implements Avaliacao {
  @ApiPropertyOptional({ type: GorduraAvaliacaoDto, description: 'Calculado pelo servidor quando dobras, sexo e nascimento bastam.' })
  gordura?: GorduraAvaliacaoDto;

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

  @ApiPropertyOptional({ type: ComposicaoAvaliacaoDto })
  @opcional @IsObject() @ValidateNested() @Type(() => ComposicaoAvaliacaoDto)
  composicao?: ComposicaoAvaliacaoDto;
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
  @ApiPropertyOptional({ type: ComposicaoAvaliacaoDto }) composicao?: ComposicaoAvaliacaoDto;
  @ApiPropertyOptional({ type: GorduraAvaliacaoDto }) gordura?: GorduraAvaliacaoDto;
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

  @ApiPropertyOptional({ enum: [...POSES_FOTO_AVALIACAO] })
  pose?: PoseFotoAvaliacao;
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
