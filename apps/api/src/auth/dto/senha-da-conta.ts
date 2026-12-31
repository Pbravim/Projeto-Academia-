import { applyDecorators } from '@nestjs/common';
import { IsString, MinLength, ValidateBy } from 'class-validator';

export const SENHA_MINIMA = 8;
/** Em bytes UTF-8, não em caracteres: o bcrypt ignora o que passa de 72 bytes. */
export const SENHA_MAXIMA = 72;

const CabeNoBcrypt = () => ValidateBy({
  name: 'senhaCabeNoBcrypt',
  validator: {
    validate: (valor: unknown) => typeof valor === 'string' && Buffer.byteLength(valor, 'utf8') <= SENHA_MAXIMA,
    defaultMessage: () => `$property must be at most ${SENHA_MAXIMA} bytes long`,
  },
});

/** Regras da senha de uma conta: as mesmas no cadastro, na redefinição e na troca. */
export function SenhaDaConta(): PropertyDecorator {
  return applyDecorators(IsString(), MinLength(SENHA_MINIMA), CabeNoBcrypt());
}
