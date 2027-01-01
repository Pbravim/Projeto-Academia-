import type {
  AvaliarTreinoIa, CategoriaProblemaAvaliacaoIa, CodigoErroAvaliacaoTreinoIa, DecidirPropostaAlteracaoIa, EstadoPropostaAlteracaoIa,
  ExercicioDaPropostaIa, ProblemaAvaliacaoIa, PropostaAlteracaoIa, TipoAlteracaoPropostaIa, TipoExercicioPrescrito,
} from '@academia/contracts';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsString, IsUUID, Length, Max, Min, ValidateIf, ValidateNested } from 'class-validator';

import { ParametrosPrescricaoDto } from '../prescricoes/prescricoes.dto';

import { RespostaPerguntaIaDto } from './geracao-treino-ia.dto';
import { MAXIMO_RESPOSTAS_DO_PEDIDO } from './proposta-treino-ia';
import {
  CATEGORIAS_PROBLEMA, MAXIMO_PONTOS_FORTES, MAXIMO_PROBLEMAS, MAXIMO_PROPOSTAS, MAXIMO_TEXTO_RELATORIO, TIPOS_ALTERACAO,
} from './relatorio-avaliacao-ia';

const aparar = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
const informado = (_: unknown, valor: unknown) => valor !== undefined;
const estados: EstadoPropostaAlteracaoIa[] = ['pendente', 'aprovada', 'rejeitada'];
const tiposExercicio: TipoExercicioPrescrito[] = ['reps_load', 'reps_only', 'cardio', 'hold'];
const decisoes: DecidirPropostaAlteracaoIa['decisao'][] = ['aprovar', 'rejeitar'];

export const CODIGOS_ERRO_AVALIACAO_TREINO_IA: CodigoErroAvaliacaoTreinoIa[] = [
  'COTA_IA_SEM_ASSINATURA_VIGENTE', 'COTA_IA_SEM_CREDITO', 'AVALIACAO_IA_EM_ANDAMENTO', 'AVALIACAO_IA_ID_REUTILIZADO', 'AVALIACAO_IA_SEM_FICHA',
  'IA_INDISPONIVEL', 'IA_PEDIDO_GRANDE_DEMAIS', 'FICHA_ALTERADA_DESDE_A_AVALIACAO', 'PROPOSTA_IA_JA_DECIDIDA', 'PROPOSTA_IA_NAO_APLICAVEL',
];

export class AvaliarTreinoIaDto implements AvaliarTreinoIa {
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

  @ApiPropertyOptional({ minLength: 1, maxLength: 2000, description: 'O que o personal quer que a avaliação observe.' })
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

export class ConsultaAvaliacoesTreinoIaDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  vinculoId!: string;
}

export class PropostaAlteracaoIaParamsDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: MAXIMO_PROPOSTAS, description: 'Número da proposta no relatório.' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAXIMO_PROPOSTAS)
  numero!: number;
}

export class DecidirPropostaAlteracaoIaDto implements DecidirPropostaAlteracaoIa {
  @ApiProperty({
    enum: decisoes,
    description: '`aprovar`: publica nova versão da ficha com esta alteração, em nome do personal. `rejeitar`: só registra a decisão.',
  })
  @IsIn(decisoes)
  decisao!: DecidirPropostaAlteracaoIa['decisao'];
}

export class ProblemaAvaliacaoIaDto implements ProblemaAvaliacaoIa {
  @ApiProperty({ enum: CATEGORIAS_PROBLEMA, description: 'Volume por grupo muscular, progressão, aderência ou outro.' })
  categoria!: CategoriaProblemaAvaliacaoIa;

  @ApiProperty({ maxLength: MAXIMO_TEXTO_RELATORIO })
  descricao!: string;
}

export class ExercicioDaPropostaIaDto implements ExercicioDaPropostaIa {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  nome!: string;

  @ApiProperty({ enum: tiposExercicio })
  tipo!: TipoExercicioPrescrito;
}

export class PropostaAlteracaoIaDto implements PropostaAlteracaoIa {
  @ApiProperty({ type: 'integer', minimum: 1, maximum: MAXIMO_PROPOSTAS, description: 'Identifica a proposta na decisão.' })
  numero!: number;

  @ApiProperty({ description: 'Ficha do vínculo que a proposta altera.' })
  prescricaoId!: string;

  @ApiProperty({ maxLength: 120 })
  nomeFicha!: string;

  @ApiProperty({
    enum: TIPOS_ALTERACAO,
    description: '`ajustar`: nova recomendação para `exercicio`. `substituir`: `exercicio` sai e `novoExercicio` entra no lugar. '
      + '`adicionar`: `novoExercicio` entra no fim da ficha. `remover`: `exercicio` sai.',
  })
  tipo!: TipoAlteracaoPropostaIa;

  @ApiPropertyOptional({ type: ExercicioDaPropostaIaDto, description: 'Exercício da ficha ajustado, substituído ou removido.' })
  exercicio?: ExercicioDaPropostaIaDto;

  @ApiPropertyOptional({ type: ExercicioDaPropostaIaDto, description: 'Exercício do catálogo do personal que entra na ficha.' })
  novoExercicio?: ExercicioDaPropostaIaDto;

  @ApiPropertyOptional({ type: ParametrosPrescricaoDto, description: 'Recomendação proposta para o exercício ajustado ou para o que entra.' })
  recomendacao?: ParametrosPrescricaoDto;

  @ApiProperty({ maxLength: MAXIMO_TEXTO_RELATORIO })
  justificativa!: string;

  @ApiProperty({ enum: estados, description: 'Decisão do personal. Só `aprovada` alterou a ficha.' })
  estado!: EstadoPropostaAlteracaoIa;

  @ApiPropertyOptional({ format: 'date-time' })
  decididaEm?: string;
}

/** Avaliação concluída: o relatório em três partes. Nenhuma ficha muda sem a aprovação da proposta. */
export class AvaliacaoTreinoIaConcluidaDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  vinculoId!: string;

  @ApiProperty({ enum: ['relatorio'] })
  estado!: 'relatorio';

  @ApiProperty({ format: 'date-time' })
  concluidaEm!: string;

  @ApiProperty({ type: [String], maxItems: MAXIMO_PONTOS_FORTES })
  pontosFortes!: string[];

  @ApiProperty({ type: [ProblemaAvaliacaoIaDto], maxItems: MAXIMO_PROBLEMAS })
  problemas!: ProblemaAvaliacaoIaDto[];

  @ApiProperty({ type: [PropostaAlteracaoIaDto], maxItems: MAXIMO_PROPOSTAS })
  propostas!: PropostaAlteracaoIaDto[];
}

/** Resposta do pedido: o relatório (consumiu um Crédito de IA) ou as perguntas (não consumiu). */
export class ResultadoAvaliacaoTreinoIaDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({
    enum: ['relatorio', 'perguntas'],
    description: '`relatorio`: avaliação concluída, um Crédito de IA consumido. `perguntas`: faltou informação essencial, nenhum crédito consumido.',
  })
  estado!: 'relatorio' | 'perguntas';

  @ApiPropertyOptional({ format: 'uuid', description: 'Presente quando `estado` é `relatorio`.' })
  vinculoId?: string;

  @ApiPropertyOptional({ format: 'date-time', description: 'Presente quando `estado` é `relatorio`.' })
  concluidaEm?: string;

  @ApiPropertyOptional({ type: [String], maxItems: MAXIMO_PONTOS_FORTES, description: 'Presente quando `estado` é `relatorio`.' })
  pontosFortes?: string[];

  @ApiPropertyOptional({ type: [ProblemaAvaliacaoIaDto], maxItems: MAXIMO_PROBLEMAS, description: 'Presente quando `estado` é `relatorio`.' })
  problemas?: ProblemaAvaliacaoIaDto[];

  @ApiPropertyOptional({ type: [PropostaAlteracaoIaDto], maxItems: MAXIMO_PROPOSTAS, description: 'Presente quando `estado` é `relatorio`.' })
  propostas?: PropostaAlteracaoIaDto[];

  @ApiPropertyOptional({ type: [String], maxItems: 10, description: 'Presente quando `estado` é `perguntas`.' })
  perguntas?: string[];
}

export class ErroAvaliacaoTreinoIaDto {
  @ApiProperty()
  statusCode!: number;

  @ApiProperty({ oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] })
  message!: string | string[];

  @ApiPropertyOptional({
    description: 'Código estável do motivo, quando houver. Da avaliação: ' + CODIGOS_ERRO_AVALIACAO_TREINO_IA.map((codigo) => `\`${codigo}\``).join(', ')
      + '. Dos gates do atendimento: `ASSINATURA_EM_CONSULTA` e `VINCULO_EM_CONSULTA`.',
    enum: [...CODIGOS_ERRO_AVALIACAO_TREINO_IA, 'ASSINATURA_EM_CONSULTA', 'VINCULO_EM_CONSULTA'],
  })
  code?: string;
}
