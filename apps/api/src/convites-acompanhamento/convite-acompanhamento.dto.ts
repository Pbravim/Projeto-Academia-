import type {
  AceitarConviteAcompanhamento, CredencialConviteAcompanhamento, EnviarConviteAcompanhamento,
} from '@academia/contracts';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsOptional, IsString, Matches, MaxLength, ValidateIf } from 'class-validator';

import { CONVITE_TOKEN } from './convite-acompanhamento.mailer';

export class EnviarConviteAcompanhamentoDto implements EnviarConviteAcompanhamento {
  @ApiProperty({ format: 'email', maxLength: 254 })
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

export class CredencialConviteAcompanhamentoDto implements CredencialConviteAcompanhamento {
  @ApiProperty({ pattern: CONVITE_TOKEN.source, writeOnly: true })
  @IsString()
  @Matches(CONVITE_TOKEN)
  token!: string;
}

export class AceitarConviteAcompanhamentoDto extends CredencialConviteAcompanhamentoDto implements AceitarConviteAcompanhamento {
  @ApiPropertyOptional({ description: 'Compartilhar com o vínculo novo as sessões anteriores exibidas na prévia. Ausente: não compartilha.' })
  @IsOptional()
  @IsBoolean()
  compartilharSessoesAnteriores?: boolean;

  @ApiPropertyOptional({ pattern: '^[0-9a-f]{64}$', description: 'Impressão do histórico exibido na prévia; obrigatória ao compartilhar.' })
  @ValidateIf((dto: AceitarConviteAcompanhamentoDto) => dto.compartilharSessoesAnteriores === true || dto.impressaoSessoesAnteriores !== undefined)
  @IsString()
  @Matches(/^[0-9a-f]{64}$/)
  impressaoSessoesAnteriores?: string;
}

const estado = (...valores: string[]) => ({
  type: 'object' as const,
  properties: { estado: { type: 'string', enum: valores } },
  required: ['estado'],
});

const estadoAceito = {
  type: 'object',
  properties: { ...estado('aceito', 'vinculo-encerrado').properties, vinculoId: { type: 'string', format: 'uuid' } },
  required: ['estado', 'vinculoId'],
};
const resumoRetorno = {
  type: 'object',
  description: 'Sessões concluídas das fichas deste personal em vínculos anteriores encerrados.',
  properties: {
    quantidade: { type: 'integer', minimum: 1 },
    primeiraConcluidaEm: { type: 'string', format: 'date-time' },
    ultimaConcluidaEm: { type: 'string', format: 'date-time' },
    impressao: { type: 'string', pattern: '^[0-9a-f]{64}$' },
  },
  required: ['quantidade', 'primeiraConcluidaEm', 'ultimaConcluidaEm', 'impressao'],
};
const estadoDisponivel = {
  type: 'object',
  properties: {
    ...estado('disponivel').properties,
    personal: { type: 'string' },
    expiraEm: { type: 'string', format: 'date-time' },
    retorno: resumoRetorno,
  },
  required: ['estado', 'personal', 'expiraEm'],
};
const estadoAguardandoVaga = {
  type: 'object' as const,
  properties: {
    ...estado('aguardando-vaga').properties,
    expiraEm: { type: 'string', format: 'date-time' },
  },
  required: ['estado', 'expiraEm'],
};

export const entregaSchema = estado('enviado', 'falha-entrega');
export const aceiteSchema = {
  oneOf: [
    estadoAceito,
    { oneOf: [estadoAguardandoVaga, estado('invalido', 'expirado', 'conta-incorreta', 'confirmar-email', 'personal-indisponivel', 'retorno-alterado')] },
  ],
};
export const consultaSchema = { oneOf: [...aceiteSchema.oneOf, estadoDisponivel] };
