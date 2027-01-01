import { Injectable } from '@nestjs/common';

import { sendResendMail } from '../../email-verification/resend-mail';

export const VALIDADE_CODIGO_SENHA_MINUTOS = 15;

@Injectable()
export class SenhaMailer {
  enviar(para: string, codigo: string): Promise<boolean> {
    return sendResendMail(para, 'Redefina sua senha / Reset your password', [
      'Cole este código em "Esqueci minha senha", no app Academia ou no painel, e escolha a senha nova.',
      'Paste this code in "Forgot my password", in the Academia app or the web panel, and choose a new password.',
      '',
      codigo,
      '',
      `O código expira em ${VALIDADE_CODIGO_SENHA_MINUTOS} minutos. Se você não pediu, ignore este e-mail: a senha continua a mesma.`,
      `The code expires in ${VALIDADE_CODIGO_SENHA_MINUTOS} minutes. If you did not request it, ignore this email: your password stays the same.`,
    ].join('\n'));
  }
}
