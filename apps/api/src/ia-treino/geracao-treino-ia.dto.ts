import type {
  CodigoErroGeracaoTreinoIa, DiaDaSemana, DiaPlanoPropostoIa, FichaPropostaIa, GerarTreinoIa, PropostaTreinoIa, RespostaPerguntaIa,
  TipoGeracaoTreinoIa,
} from '@academia/contracts';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsString, IsUUID, Length, Max, Min, ValidateIf, ValidateNested } from 'class-validator';

import { ExercicioDePrescricaoDto } from '../prescricoes/prescricoes.dto';

import { DIAS, MAXIMO_RESPOSTAS_DO_PEDIDO } from './proposta-treino-ia';

const tipos: TipoGeracaoTreinoIa[] = ['ficha', 'conjunto'];
const aparar = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
const informado = (_: unknown, valor: unknown) => valor !== undefined;

export const CODIGOS_ERRO_GERACAO_TREINO_IA: CodigoErroGeracaoTreinoIa[] = [
  'COTA_IA_SEM_ASSINATURA_VIGENTE', 'COTA_IA_SEM_CREDITO', 'GERACAO_IA_EM_ANDAMENTO', 'GERACAO_IA_ID_REUTILIZADO', 'IA_INDISPONIVEL',
  'IA_PEDIDO_GRANDE_DEMAIS',
];

export class RespostaPerguntaIaDto implements RespostaPerguntaIa {
  @ApiProperty({ minLength: 1, maxLength: 500 })
  @Transform(aparar)
  @IsString()
  @Length(1, 500)
  pergunta!: string;

  @ApiProperty({ minLength: 1, maxLength: 1000 })
  @Transform(aparar)
  @IsString()
  @Length(1, 1000)
  resposta!: string;
}

export class GerarTreinoIaDto implements GerarTreinoIa {
  @ApiProperty({
    format: 'uuid',
    description: 'Identificador do pedido e chave de idempotência: um novo a cada pedido (inclusive ao reenviar com respostas); '
      + 'repita o mesmo só nas novas tentativas do mesmo pedido.',
  })
  @IsUUID()
  id!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  vinculoId!: string;

  @ApiProperty({ enum: tipos, description: '`ficha`: uma ficha isolada. `conjunto`: fichas com proposta de plano semanal.' })
  @IsIn(tipos)
  tipo!: TipoGeracaoTreinoIa;

  @ApiPropertyOptional({ type: 'integer', minimum: 1, maximum: 7, description: 'Dias de treino por semana disponíveis.' })
  @ValidateIf(informado)
  @IsInt()
  @Min(1)
  @Max(7)
  disponibilidadeDias?: number;

  @ApiPropertyOptional({ type: 'integer', minimum: 5, maximum: 600 })
  @ValidateIf(informado)
  @IsInt()
  @Min(5)
  @Max(600)
  duracaoSessaoMinutos?: number;

  @ApiPropertyOptional({ minLength: 1, maxLength: 500 })
  @Transform(aparar)
  @ValidateIf(informado)
  @IsString()
  @Length(1, 500)
  equipamentos?: string;

  @ApiPropertyOptional({ minLength: 1, maxLength: 2000 })
  @Transform(aparar)
  @ValidateIf(informado)
  @IsString()
  @Length(1, 2000)
  orientacoes?: string;

  @ApiPropertyOptional({ type: [RespostaPerguntaIaDto], maxItems: MAXIMO_RESPOSTAS_DO_PEDIDO })
  @ValidateIf(informado)
  @IsArray()
  @ArrayMaxSize(MAXIMO_RESPOSTAS_DO_PEDIDO)
  @Type(() => RespostaPerguntaIaDto)
  @ValidateNested({ each: true })
  respostas?: RespostaPerguntaIaDto[];
}

export class ConsultaGeracoesTreinoIaDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  vinculoId!: string;
}

export class FichaPropostaIaDto implements FichaPropostaIa {
  @ApiProperty({ maxLength: 120 })
  nome!: string;

  @ApiProperty({ type: [ExercicioDePrescricaoDto] })
  exercicios!: ExercicioDePrescricaoDto[];
}

export class DiaPlanoPropostoIaDto implements DiaPlanoPropostoIa {
  @ApiProperty({ enum: DIAS })
  dia!: DiaDaSemana;

  @ApiProperty({ type: 'integer', nullable: true, minimum: 0, description: 'Posição da ficha em `fichas`; nulo é descanso.' })
  ficha!: number | null;
}

export class PropostaTreinoIaDto implements PropostaTreinoIa {
  @ApiPropertyOptional({ maxLength: 2000 })
  resumo?: string;

  @ApiProperty({ type: [FichaPropostaIaDto] })
  fichas!: FichaPropostaIaDto[];

  @ApiPropertyOptional({ type: [DiaPlanoPropostoIaDto], description: 'Só no conjunto: os sete dias da semana.' })
  plano?: DiaPlanoPropostoIaDto[];
}

/** Geração concluída: a proposta aguarda a revisão do personal; nada foi publicado. */
export class GeracaoTreinoIaConcluidaDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  vinculoId!: string;

  @ApiProperty({ enum: tipos })
  tipo!: TipoGeracaoTreinoIa;

  @ApiProperty({ enum: ['proposta'] })
  estado!: 'proposta';

  @ApiProperty({ format: 'date-time' })
  concluidaEm!: string;

  @ApiProperty({ type: PropostaTreinoIaDto })
  proposta!: PropostaTreinoIaDto;
}

/** Resposta do pedido: a proposta (consumiu um Crédito de IA) ou as perguntas (não consumiu). */
export class ResultadoGeracaoTreinoIaDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({
    enum: ['proposta', 'perguntas'],
    description: '`proposta`: geração concluída, um Crédito de IA consumido. `perguntas`: faltou informação essencial, nenhum crédito consumido.',
  })
  estado!: 'proposta' | 'perguntas';

  @ApiPropertyOptional({ format: 'uuid', description: 'Presente quando `estado` é `proposta`.' })
  vinculoId?: string;

  @ApiPropertyOptional({ enum: tipos, description: 'Presente quando `estado` é `proposta`.' })
  tipo?: TipoGeracaoTreinoIa;

  @ApiPropertyOptional({ format: 'date-time', description: 'Presente quando `estado` é `proposta`.' })
  concluidaEm?: string;

  @ApiPropertyOptional({ type: PropostaTreinoIaDto, description: 'Presente quando `estado` é `proposta`.' })
  proposta?: PropostaTreinoIaDto;

  @ApiPropertyOptional({ type: [String], maxItems: 10, description: 'Presente quando `estado` é `perguntas`.' })
  perguntas?: string[];
}

export class ErroGeracaoTreinoIaDto {
  @ApiProperty()
  statusCode!: number;

  @ApiProperty({ oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] })
  message!: string | string[];

  @ApiPropertyOptional({
    description: 'Código estável do motivo, quando houver. Da geração: ' + CODIGOS_ERRO_GERACAO_TREINO_IA.map((codigo) => `\`${codigo}\``).join(', ')
      + '. Dos gates do atendimento: `ASSINATURA_EM_CONSULTA` e `VINCULO_EM_CONSULTA`.',
    enum: [...CODIGOS_ERRO_GERACAO_TREINO_IA, 'ASSINATURA_EM_CONSULTA', 'VINCULO_EM_CONSULTA'],
  })
  code?: string;
}
