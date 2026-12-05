import type { CredencialConviteAcompanhamento, EnviarConviteAcompanhamento } from '@academia/contracts';
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, Matches, MaxLength } from 'class-validator';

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
const estadoDisponivel = {
  type: 'object',
  properties: {
    ...estado('disponivel').properties,
    personal: { type: 'string' },
    expiraEm: { type: 'string', format: 'date-time' },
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
    { oneOf: [estadoAguardandoVaga, estado('invalido', 'expirado', 'conta-incorreta', 'confirmar-email', 'personal-indisponivel')] },
  ],
};
export const consultaSchema = { oneOf: [...aceiteSchema.oneOf, estadoDisponivel] };
