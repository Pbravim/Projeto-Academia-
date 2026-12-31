import type { EsqueciSenhaDto as EsqueciSenha, RedefinirSenhaDto as RedefinirSenha, TrocarSenhaDto as TrocarSenha } from '@academia/contracts';
import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty, IsString, Matches } from 'class-validator';

import { SENHA_MAXIMA, SENHA_MINIMA, SenhaDaConta } from '../dto/senha-da-conta';

const senhaNova = { minLength: SENHA_MINIMA, maxLength: SENHA_MAXIMA, writeOnly: true };

export class EsqueciSenhaDto implements EsqueciSenha {
  @ApiProperty({ format: 'email' })
  @IsEmail()
  email!: string;
}

export class RedefinirSenhaDto implements RedefinirSenha {
  @ApiProperty({ format: 'email' })
  @IsEmail()
  email!: string;

  @ApiProperty({ minLength: 24, maxLength: 24, writeOnly: true, description: 'Código recebido por e-mail.' })
  @IsString()
  @Matches(/^[a-f0-9]{24}$/i)
  codigo!: string;

  @ApiProperty(senhaNova)
  @SenhaDaConta()
  novaSenha!: string;
}

export class TrocarSenhaDto implements TrocarSenha {
  @ApiProperty({ writeOnly: true })
  @IsString()
  @IsNotEmpty()
  senhaAtual!: string;

  @ApiProperty(senhaNova)
  @SenhaDaConta()
  novaSenha!: string;
}

export class TokensDaContaDto {
  @ApiProperty()
  accessToken!: string;

  @ApiProperty({ format: 'uuid' })
  refreshToken!: string;
}

export const erroSenhaSchema = {
  type: 'object',
  required: ['statusCode', 'message'],
  properties: {
    statusCode: { type: 'integer' },
    code: { type: 'string', enum: ['CODIGO_SENHA_INVALIDO', 'SENHA_ATUAL_INCORRETA'] },
    message: { oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] },
    error: { type: 'string' },
  },
};
