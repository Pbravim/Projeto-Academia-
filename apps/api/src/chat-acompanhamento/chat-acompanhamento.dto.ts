import type { AnexoMensagemAcompanhamento, EnviarMensagemAcompanhamento, HistoricoConversaAcompanhamento, MensagemAcompanhamento, PaginaConversaAcompanhamento, PapelNoVinculo } from '@academia/contracts';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, IsUUID, Length, Matches, NotContains } from 'class-validator';

export const papeis = { aluno: 'aluno', personal: 'personal' } as const;

export class EnviarMensagemDto implements EnviarMensagemAcompanhamento {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  tentativaId!: string;

  @ApiProperty({ minLength: 1, maxLength: 2000 })
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @Length(1, 2000)
  @NotContains('\0')
  texto!: string;
}

export class EnviarAnexoDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  tentativaId!: string;
}

export const tiposAnexo = ['image/jpeg', 'image/png', 'application/pdf'] as const;

export class AnexoMensagemAcompanhamentoDto implements AnexoMensagemAcompanhamento {
  @ApiProperty({ enum: tiposAnexo }) tipo!: AnexoMensagemAcompanhamento['tipo'];
  @ApiProperty({ minimum: 1, maximum: 20_000_000 }) tamanho!: number;
}

export class ConsultaConversaDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  anterior?: string;
}

export class RegistrarDispositivoPushDto {
  @ApiProperty({ minLength: 20, maxLength: 255, pattern: '^ExponentPushToken\\[.+\\]$|^ExpoPushToken\\[.+\\]$' })
  @IsString()
  @Length(20, 255)
  @Matches(/^ExponentPushToken\[[A-Za-z0-9_-]+\]$|^ExpoPushToken\[[A-Za-z0-9_-]+\]$/)
  token!: string;
}

export class MensagemAcompanhamentoDto implements MensagemAcompanhamento {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: papeis }) autor!: PapelNoVinculo;
  @ApiProperty() texto!: string;
  @ApiProperty({ format: 'date-time' }) enviadaEm!: string;
  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true }) removidaEm?: string | null;
  @ApiPropertyOptional({ type: AnexoMensagemAcompanhamentoDto, description: 'Ausente em mensagens de texto e removidas.' })
  anexo?: AnexoMensagemAcompanhamento;
}

export class PaginaConversaDto implements PaginaConversaAcompanhamento {
  @ApiProperty({ enum: ['ativo', 'encerrado'] }) estado!: PaginaConversaAcompanhamento['estado'];
  @ApiProperty() podeEnviar!: boolean;
  @ApiPropertyOptional({
    enum: [true],
    description: 'Presente só para o personal quando este vínculo está em Modo de consulta pela redução do limite de alunos ativos: '
      + 'a conversa fica para leitura. O aluno recebe apenas o motivo neutro `CONVERSA_SOMENTE_LEITURA`.',
  })
  vinculoEmConsulta?: true;
  @ApiPropertyOptional({
    enum: ['ASSINATURA_EM_CONSULTA', 'TRANSICAO_PILOTO_EM_CONSULTA', 'CONVERSA_SOMENTE_LEITURA'],
    description: 'Presente quando a conversa está só para leitura pelo Modo de consulta da assinatura do personal. O personal recebe '
      + '`ASSINATURA_EM_CONSULTA` (assinatura vencida) ou `TRANSICAO_PILOTO_EM_CONSULTA` (participante do piloto que não contratou após o '
      + 'lançamento público); o aluno recebe o motivo neutro `CONVERSA_SOMENTE_LEITURA`, que não revela a assinatura.',
  })
  motivoSomenteLeitura?: PaginaConversaAcompanhamento['motivoSomenteLeitura'];
  @ApiProperty({ type: [MensagemAcompanhamentoDto] }) mensagens!: MensagemAcompanhamento[];
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) anterior!: string | null;
}

export class HistoricoConversaDto implements HistoricoConversaAcompanhamento {
  @ApiProperty({ format: 'uuid' }) vinculoId!: string;
  @ApiProperty({ type: String, nullable: true }) nomePersonal!: string | null;
  @ApiProperty({ format: 'date-time' }) iniciadoEm!: string;
}
