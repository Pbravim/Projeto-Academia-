import { Injectable } from '@nestjs/common';

import { EMAIL_CODE_VALIDITY_MINUTES } from './email-verification.state';
import { sendResendMail } from './resend-mail';

@Injectable()
export class EmailVerificationMailer {
  send(to: string, code: string): Promise<boolean> {
    return sendResendMail(to, 'Confirme seu e-mail / Confirm your email', [
            'Cole este código em Perfil → Configurações → Backup na nuvem no app Academia.',
            'Paste this code in Profile → Settings → Cloud backup in the Academia app.',
            '',
            code,
            '',
            `O código expira em ${EMAIL_CODE_VALIDITY_MINUTES} minutos. Se você não solicitou, ignore este e-mail.`,
            `The code expires in ${EMAIL_CODE_VALIDITY_MINUTES} minutes. If you did not request it, ignore this email.`,
    ].join('\n'));
  }
}
