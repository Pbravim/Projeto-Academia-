import type {
  AtualizarPlanoPrescrito, BlocoPrescrito, BlocoPrescritoRecebido, DiaDoPlanoPrescrito, ObjetivoBlocoPrescrito, PlanoPrescritoRecebido,
  PosicaoDoAlunoNoPlano, PosicaoDoAlunoRecebida, PublicarPlanoPrescrito, RegraBlocoPrescrito,
} from '@academia/contracts';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsObject, IsString, IsUUID, Length, Max, Min, ValidateIf, ValidateNested } from 'class-validator';

import { MAXIMO_BLOCOS, MAXIMO_SEMANAS_DO_BLOCO, objetivosDoBloco, regrasDoBloco } from './plano-prescrito-conteudo';
import { DiaPlanoConectadoDto, DiaPropostoDto } from './propostas-plano.dto';

/** Declarado no próprio campo (sem classe) para não entrar um esquema novo no contrato. */
const posicaoDoAlunoSchema = {
  type: 'object' as const,
  additionalProperties: { type: 'integer' },
  description: 'Onde o aluno continua: `bloco` (índice na versão publicada, a partir de 0) e `semana` (a partir de 1, dentro dele).'
    + ' Na resposta vem também `desdeVersao`, a versão em que o personal escolheu.',
};

const aparar = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;

export class BlocoPrescritoDto implements BlocoPrescrito {
  @ApiProperty({ minLength: 1, maxLength: 120 })
  @Transform(aparar)
  @IsString()
  @Length(1, 120)
  nome!: string;

  @ApiProperty({ enum: objetivosDoBloco })
  @IsIn(objetivosDoBloco)
  objetivo!: ObjetivoBlocoPrescrito;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: MAXIMO_SEMANAS_DO_BLOCO, nullable: true, description: 'Nulo = sem fim; só no último bloco.' })
  @ValidateIf((_, valor: unknown) => valor !== null)
  @IsInt()
  @Min(1)
  @Max(MAXIMO_SEMANAS_DO_BLOCO)
  semanas!: number | null;

  @ApiProperty({ enum: regrasDoBloco })
  @IsIn(regrasDoBloco)
  regra!: RegraBlocoPrescrito;

  @ApiProperty({ type: [DiaPropostoDto], minItems: 7, maxItems: 7, description: 'Os sete dias da semana modelo; ficha nula é dia livre.' })
  @IsArray()
  @ArrayMinSize(7)
  @ArrayMaxSize(7)
  @Type(() => DiaPropostoDto)
  @ValidateNested({ each: true })
  dias!: DiaPropostoDto[];
}

class ConteudoPlanoPrescritoDto {
  @ApiProperty({ minLength: 1, maxLength: 120 })
  @Transform(aparar)
  @IsString()
  @Length(1, 120)
  nome!: string;

  @ApiProperty({ type: [BlocoPrescritoDto], minItems: 1, maxItems: MAXIMO_BLOCOS })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAXIMO_BLOCOS)
  @Type(() => BlocoPrescritoDto)
  @ValidateNested({ each: true })
  blocos!: BlocoPrescritoDto[];
}

export class PublicarPlanoPrescritoDto extends ConteudoPlanoPrescritoDto implements PublicarPlanoPrescrito {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  vinculoId!: string;
}

export class AtualizarPlanoPrescritoDto extends ConteudoPlanoPrescritoDto implements AtualizarPlanoPrescrito {
  @ApiProperty({ type: 'integer', minimum: 1 })
  @IsInt()
  @Min(1)
  versaoBase!: number;

  @ApiPropertyOptional(posicaoDoAlunoSchema)
  // Campos e limites são conferidos no serviço, contra os blocos enviados (`validarPosicao`).
  @ValidateIf((_, valor: unknown) => valor !== undefined)
  @IsObject()
  posicaoDoAluno?: PosicaoDoAlunoNoPlano;
}

export class ConsultarPlanosPublicadosDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  vinculoId!: string;
}

export class DiaDoPlanoPrescritoDto extends DiaPlanoConectadoDto implements DiaDoPlanoPrescrito {
  @ApiPropertyOptional({ type: 'integer', minimum: 1 })
  estadoRev?: number;

  @ApiPropertyOptional({ enum: [true], description: 'A ficha do dia foi arquivada ou retirada depois da publicação.' })
  indisponivel?: true;
}

export class BlocoPrescritoRecebidoDto implements BlocoPrescritoRecebido {
  @ApiProperty()
  nome!: string;

  @ApiProperty({ enum: objetivosDoBloco })
  objetivo!: ObjetivoBlocoPrescrito;

  @ApiProperty({ type: 'integer', nullable: true })
  semanas!: number | null;

  @ApiProperty({ enum: regrasDoBloco })
  regra!: RegraBlocoPrescrito;

  @ApiProperty({ type: [DiaDoPlanoPrescritoDto] })
  dias!: DiaDoPlanoPrescritoDto[];
}

export class PlanoPrescritoRecebidoDto implements PlanoPrescritoRecebido {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  vinculoId!: string;

  @ApiProperty()
  nomePersonal!: string;

  @ApiProperty({ type: 'integer', minimum: 1 })
  versao!: number;

  @ApiProperty({ format: 'date-time' })
  publicadoEm!: string;

  @ApiProperty()
  nome!: string;

  @ApiProperty({ type: [BlocoPrescritoRecebidoDto] })
  blocos!: BlocoPrescritoRecebidoDto[];

  @ApiPropertyOptional(posicaoDoAlunoSchema)
  posicaoDoAluno?: PosicaoDoAlunoRecebida;
}
