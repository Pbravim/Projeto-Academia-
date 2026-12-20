import type {
  CodigoEscolhaVinculosAtivos, ConsultaReducaoCapacidade, EscolherVinculosAtivos, VinculoNaReducaoCapacidade,
} from '@academia/contracts';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayUnique, IsArray, IsUUID } from 'class-validator';

/** Teto folgado: nenhuma carteira chega perto disso, e o corpo não cresce sem limite. */
const MAXIMO_DE_VINCULOS_NA_ESCOLHA = 1_000;

const CODIGOS_ESCOLHA: CodigoEscolhaVinculosAtivos[] = ['ESCOLHA_ACIMA_DO_LIMITE', 'ESCOLHA_COM_VINCULO_INVALIDO', 'ESCOLHA_SEM_REDUCAO_PROGRAMADA'];

export class EscolherVinculosAtivosDto implements EscolherVinculosAtivos {
  @ApiProperty({
    type: [String], format: 'uuid', maxItems: MAXIMO_DE_VINCULOS_NA_ESCOLHA, uniqueItems: true,
    description: 'Vínculos que continuam ativos na redução. Substitui a escolha anterior; lista vazia a desfaz (valem os mais antigos).',
  })
  @IsArray()
  @ArrayMaxSize(MAXIMO_DE_VINCULOS_NA_ESCOLHA)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  vinculoIds!: string[];
}

export class VinculoNaReducaoCapacidadeDto implements VinculoNaReducaoCapacidade {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Nome do aluno.' })
  nome!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  iniciadoEm!: string;

  @ApiProperty({ description: 'O vínculo está em Modo de consulta pela redução: dados preservados, só para leitura.' })
  emConsulta!: boolean;

  @ApiProperty({ description: 'O personal escolheu previamente manter este vínculo ativo.' })
  escolhido!: boolean;

  @ApiProperty({
    description: 'Situação prevista sob `limiteFuturo`: quem já está ativo fica à frente, depois os escolhidos e, por fim, os vínculos mais '
      + 'antigos. Os demais passam ao (ou seguem em) Modo de consulta.',
  })
  ativoNoLimiteFuturo!: boolean;
}

export class ConsultaReducaoCapacidadeDto implements ConsultaReducaoCapacidade {
  @ApiProperty({ type: 'integer', nullable: true, description: 'Limite de alunos ativos em vigor; nulo sem cadastro profissional.' })
  limiteAlunosAtivos!: number | null;

  @ApiProperty({
    type: 'integer', nullable: true,
    description: 'Limite que passa a valer na próxima renovação, considerando os blocos adicionais cuja renovação foi cancelada. Igual a '
      + '`limiteAlunosAtivos` quando não há redução programada.',
  })
  limiteFuturo!: number | null;

  @ApiProperty({
    type: String, format: 'date-time', nullable: true,
    description: 'Quando a redução programada passa a valer (fim da vigência do primeiro bloco cancelado); nulo sem redução programada.',
  })
  reducaoEm!: string | null;

  @ApiProperty({ type: 'integer', minimum: 0, description: 'Vínculos ativos de fato: não encerrados e fora do Modo de consulta.' })
  vinculosAtivos!: number;

  @ApiProperty({
    type: 'integer', minimum: 0,
    description: 'Vínculos em Modo de consulta pela redução; têm prioridade de reativação sobre a fila de novos aceites.',
  })
  vinculosEmConsulta!: number;

  @ApiProperty({ type: () => [VinculoNaReducaoCapacidadeDto], description: 'Vínculos não encerrados, do mais antigo para o mais novo.' })
  vinculos!: VinculoNaReducaoCapacidadeDto[];
}

export class ErroEscolhaVinculosAtivosDto {
  @ApiProperty()
  statusCode!: number;

  @ApiProperty({ oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] })
  message!: string | string[];

  @ApiPropertyOptional({
    enum: CODIGOS_ESCOLHA,
    description: 'Presente quando a escolha é recusada pela regra: `ESCOLHA_ACIMA_DO_LIMITE` (mais vínculos do que o limite que passa a '
      + 'valer), `ESCOLHA_COM_VINCULO_INVALIDO` (só vínculos ativos da própria conta) ou `ESCOLHA_SEM_REDUCAO_PROGRAMADA`. Ausente quando o '
      + 'corpo é inválido.',
  })
  code?: CodigoEscolhaVinculosAtivos;
}
