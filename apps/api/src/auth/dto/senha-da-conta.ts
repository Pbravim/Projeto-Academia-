import { applyDecorators } from '@nestjs/common';
import { IsString, MaxLength, MinLength } from 'class-validator';

export const SENHA_MINIMA = 8;
/** O bcrypt ignora o que passa de 72 bytes. */
export const SENHA_MAXIMA = 72;

/** Regras da senha de uma conta: as mesmas no cadastro, na redefinição e na troca. */
export function SenhaDaConta(): PropertyDecorator {
  return applyDecorators(IsString(), MinLength(SENHA_MINIMA), MaxLength(SENHA_MAXIMA));
}
