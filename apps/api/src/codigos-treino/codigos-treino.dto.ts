import type { CodigoTreino, ExercicioTreinoCompartilhado, MetodoTreinoCompartilhado, TreinoCompartilhado } from '@academia/contracts';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsNumber, IsObject, IsString, Length, Matches, Max, Min, ValidateIf, ValidateNested,
} from 'class-validator';

export const ESQUEMA_TREINO_COMPARTILHADO = 'projeto-academia/treino@1';
export const METODOS_TREINO_COMPARTILHADO: MetodoTreinoCompartilhado[] = ['normal', 'drop_set', 'piramide', 'rest_pause'];
/** Teto do treino guardado: com os limites de cada campo, a cópia fica em poucas dezenas de KiB. */
export const LIMITE_EXERCICIOS_TREINO_COMPARTILHADO = 100;

const texto = Transform(({ value }) => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value);
/** Sem caracteres de controle nem metade de par substituto: o jsonb do PostgreSQL os recusa. */
const semControle = Matches(/^[^\p{Cc}\p{Cs}]*$/u, { message: '$property não pode ter caracteres de controle.' });
/** O app não limita o objetivo; o teto só impede abuso. */
export const LIMITE_OBJETIVO_TREINO_COMPARTILHADO = 2000;
const opcional = ValidateIf((_objeto, valor: unknown) => valor !== undefined);
const numero = IsNumber({ allowNaN: false, allowInfinity: false });
const inteiro = (minimum: number, maximum: number) => ({ type: 'integer' as const, minimum, maximum });
const medida = (maximum: number) => ({ type: Number, minimum: 0, maximum });

export class ExercicioTreinoCompartilhadoDto implements ExercicioTreinoCompartilhado {
  @ApiProperty({ minLength: 1, maxLength: 200 })
  @texto @IsString() @semControle @Length(1, 200)
  nome!: string;

  @ApiPropertyOptional({ minLength: 1, maxLength: 100 })
  @opcional @texto @IsString() @semControle @Length(1, 100)
  equipamento?: string;

  @ApiPropertyOptional(inteiro(1, 99))
  @opcional @IsInt() @Min(1) @Max(99)
  seriesAlvo?: number;

  @ApiPropertyOptional(inteiro(1, 999))
  @opcional @IsInt() @Min(1) @Max(999)
  repsAlvo?: number;

  @ApiPropertyOptional({ ...inteiro(1, 999), description: 'Teto da faixa de repetições; `repsAlvo` é o piso.' })
  @opcional @IsInt() @Min(1) @Max(999)
  repsMax?: number;

  @ApiPropertyOptional({ ...inteiro(0, 5), description: 'Repetições na reserva.' })
  @opcional @IsInt() @Min(0) @Max(5)
  rirAlvo?: number;

  @ApiPropertyOptional({ enum: METODOS_TREINO_COMPARTILHADO })
  @opcional @IsIn(METODOS_TREINO_COMPARTILHADO)
  metodo?: MetodoTreinoCompartilhado;

  @ApiPropertyOptional(inteiro(0, 3600))
  @opcional @IsInt() @Min(0) @Max(3600)
  descansoSegundos?: number;

  @ApiPropertyOptional({ minLength: 1, maxLength: 20, description: 'Rótulo do grupo de bi-set ou circuito.' })
  @opcional @texto @IsString() @semControle @Length(1, 20)
  grupo?: string;

  @ApiPropertyOptional(medida(86_400))
  @opcional @numero @Min(0) @Max(86_400)
  duracaoSegundos?: number;

  @ApiPropertyOptional(medida(1_000_000))
  @opcional @numero @Min(0) @Max(1_000_000)
  distanciaMetros?: number;

  @ApiPropertyOptional(medida(1_000_000))
  @opcional @numero @Min(0) @Max(1_000_000)
  intensidade?: number;
}

/** O conteúdo do arquivo de exportação do app; campo desconhecido é recusado pelo ValidationPipe global. */
export class TreinoCompartilhadoDto implements TreinoCompartilhado {
  @ApiProperty({ enum: [ESQUEMA_TREINO_COMPARTILHADO] })
  @IsIn([ESQUEMA_TREINO_COMPARTILHADO])
  schema!: typeof ESQUEMA_TREINO_COMPARTILHADO;

  @ApiProperty({ minLength: 2, maxLength: 200 })
  @texto @IsString() @semControle @Length(2, 200)
  nome!: string;

  @ApiPropertyOptional({ minLength: 1, maxLength: LIMITE_OBJETIVO_TREINO_COMPARTILHADO })
  @opcional @texto @IsString() @semControle @Length(1, LIMITE_OBJETIVO_TREINO_COMPARTILHADO)
  objetivo?: string;

  @ApiProperty({ type: [ExercicioTreinoCompartilhadoDto], minItems: 1, maxItems: LIMITE_EXERCICIOS_TREINO_COMPARTILHADO })
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(LIMITE_EXERCICIOS_TREINO_COMPARTILHADO)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => ExercicioTreinoCompartilhadoDto)
  exercicios!: ExercicioTreinoCompartilhadoDto[];
}

export class CodigoTreinoDto implements CodigoTreino {
  @ApiProperty({ example: 'K7M2PQ9X', description: 'Oito letras e números, sem 0, 1, I, L e O.' })
  codigo!: string;

  @ApiProperty({ description: 'Nome do treino no momento em que o código foi gerado.' })
  nome!: string;

  @ApiProperty({ format: 'date-time' })
  criadoEm!: string;

  @ApiProperty({ format: 'date-time' })
  expiraEm!: string;
}

export const erroCodigoTreinoSchema = {
  type: 'object',
  required: ['statusCode', 'message'],
  properties: {
    statusCode: { type: 'integer' },
    message: { oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] },
    error: { type: 'string' },
  },
};
