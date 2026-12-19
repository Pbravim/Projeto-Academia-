import type {
  AcessoAssinaturaProfissional,
  CodigoConversaSomenteLeitura,
  CodigoSuspensaoAssinaturaProfissional,
  ConsultaAssinaturaProfissional,
  EstadoAssinaturaProfissional,
  ItemOfertaAssinaturaProfissional,
  OfertaAssinaturaProfissional,
  PeriodicidadeAssinaturaProfissional,
} from '@academia/contracts';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

const ESTADOS: EstadoAssinaturaProfissional[] = ['sem-assinatura', 'ativa', 'cancelada', 'expirada'];
const ACESSOS: AcessoAssinaturaProfissional[] = ['vigente', 'em-tolerancia', 'em-consulta'];
type CodigoErro = CodigoSuspensaoAssinaturaProfissional | CodigoConversaSomenteLeitura;
const CODIGOS_SUSPENSAO: CodigoErro[] = ['ASSINATURA_EM_CONSULTA', 'ASSINATURA_EXIGE_RENOVACAO', 'CONVERSA_SOMENTE_LEITURA'];
const PERIODICIDADES: PeriodicidadeAssinaturaProfissional[] = ['mensal'];

export class ItemOfertaAssinaturaProfissionalDto implements ItemOfertaAssinaturaProfissional {
  @ApiProperty({ type: 'integer', minimum: 0, description: 'Preço por período, em centavos da moeda da oferta.' })
  precoCentavos!: number;

  @ApiProperty({ type: 'integer', minimum: 0, description: 'Vagas de alunos ativos concedidas.' })
  vagas!: number;
}

export class OfertaAssinaturaProfissionalDto implements OfertaAssinaturaProfissional {
  @ApiProperty({ example: 'BRL', description: 'Código ISO 4217.' })
  moeda!: string;

  @ApiProperty({ enum: PERIODICIDADES })
  periodicidade!: PeriodicidadeAssinaturaProfissional;

  @ApiProperty({ type: () => ItemOfertaAssinaturaProfissionalDto })
  assinatura!: ItemOfertaAssinaturaProfissionalDto;

  @ApiProperty({ type: () => ItemOfertaAssinaturaProfissionalDto })
  blocoAdicional!: ItemOfertaAssinaturaProfissionalDto;
}

export class ConsultaAssinaturaProfissionalDto implements ConsultaAssinaturaProfissional {
  @ApiProperty({ enum: ESTADOS })
  estado!: EstadoAssinaturaProfissional;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  vigenciaInicio!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  vigenciaFim!: string | null;

  @ApiPropertyOptional({
    enum: ACESSOS,
    description: 'Acesso derivado da vigência: vigente, em Prazo de tolerância (atendimento manual aos alunos atuais; novos vínculos e IA '
      + 'exigem renovação) ou em Modo de consulta (somente leitura até renovar). Ausente para quem nunca teve assinatura.',
  })
  acesso?: AcessoAssinaturaProfissional;

  @ApiPropertyOptional({
    type: String, format: 'date-time',
    description: 'Data-limite do Prazo de tolerância: fim da vigência mais o prazo configurado na oferta. Presente junto com `acesso`.',
  })
  toleranciaFim?: string;

  @ApiPropertyOptional({
    type: Boolean, enum: [true],
    description: 'Presente (`true`) quando `acesso` e `toleranciaFim` vêm da transição do piloto para a oferta pública: participante do piloto '
      + 'que ainda não contratou, a partir do lançamento público. Nesse caso `toleranciaFim` é o lançamento mais o Prazo de tolerância e '
      + '`estado` segue `sem-assinatura`. As operações suspensas devolvem os mesmos códigos da assinatura vencida.',
  })
  transicaoPiloto?: true;

  @ApiPropertyOptional({
    type: 'integer', minimum: 0,
    description: 'Capacidade da assinatura: vagas da oferta mais as dos blocos adicionais vigentes. Presente junto com `acesso`.',
  })
  capacidadeTotal?: number;

  @ApiPropertyOptional({
    type: 'integer', minimum: 0,
    description: 'Blocos adicionais de vagas vigentes; cada um soma `oferta.blocoAdicional.vagas`. Presente junto com `acesso`.',
  })
  blocosAdicionais?: number;

  @ApiProperty({ type: 'integer', nullable: true, description: 'Limite de alunos ativos em vigor; nulo sem cadastro profissional.' })
  limiteAlunosAtivos!: number | null;

  @ApiProperty({ type: 'integer', minimum: 0 })
  vinculosAtivos!: number;

  @ApiPropertyOptional({
    type: 'integer', minimum: 1,
    description: 'Quantos dos `vinculosAtivos` estão em Modo de consulta pela redução do limite de alunos ativos. Ausente quando não há nenhum.',
  })
  vinculosEmConsulta?: number;

  @ApiProperty({ type: () => OfertaAssinaturaProfissionalDto })
  oferta!: OfertaAssinaturaProfissionalDto;
}

export class ErroAssinaturaProfissionalDto {
  @ApiProperty()
  statusCode!: number;

  @ApiProperty()
  message!: string;

  @ApiPropertyOptional({
    enum: CODIGOS_SUSPENSAO,
    description: 'Presente no 403 das operações suspensas pela assinatura (envio de mensagem, publicação de ficha, avaliação, convite): '
      + '`ASSINATURA_EM_CONSULTA` após o Prazo de tolerância; `ASSINATURA_EXIGE_RENOVACAO` para novos vínculos já na tolerância. '
      + 'O aluno nunca recebe esses códigos: na conversa em Modo de consulta ele recebe o neutro `CONVERSA_SOMENTE_LEITURA`.',
  })
  code?: CodigoErro;
}

/** Texto do 403 nas operações que a assinatura suspende; o corpo traz `code` (ver `ErroAssinaturaProfissionalDto`). */
export const DESCRICAO_SUSPENSAO_ASSINATURA = 'Sem permissão. Quando a causa é a Assinatura profissional vencida, o corpo traz `code`: '
  + '`ASSINATURA_EM_CONSULTA` (Modo de consulta, após o Prazo de tolerância) ou `ASSINATURA_EXIGE_RENOVACAO` (novos vínculos, já na tolerância). '
  + 'Na conversa, o aluno recebe o código neutro `CONVERSA_SOMENTE_LEITURA`.';

/** Resposta 403 tipada para os controllers das operações suspensas. */
export const respostaSuspensaoAssinatura = { type: ErroAssinaturaProfissionalDto, description: DESCRICAO_SUSPENSAO_ASSINATURA };
