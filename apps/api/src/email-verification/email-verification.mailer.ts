import { Injectable } from '@nestjs/common';

import { EMAIL_CODE_VALIDITY_MINUTES } from './email-verification.state';

@Injectable()
export class EmailVerificationMailer {
  async send(to: string, code: string): Promise<boolean> {
    const apiKey = process.env.EMAIL_VERIFICATION_RESEND_API_KEY?.trim();
    const from = process.env.EMAIL_VERIFICATION_FROM?.trim();
    if (!apiKey || !from) return false;

    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from,
          to: [to],
          subject: 'Confirme seu e-mail / Confirm your email',
          text: [
            'Cole este código em Perfil → Configurações → Backup na nuvem no app Academia.',
            'Paste this code in Profile → Settings → Cloud backup in the Academia app.',
            '',
            code,
            '',
            `O código expira em ${EMAIL_CODE_VALIDITY_MINUTES} minutos. Se você não solicitou, ignore este e-mail.`,
            `The code expires in ${EMAIL_CODE_VALIDITY_MINUTES} minutes. If you did not request it, ignore this email.`,
          ].join('\n'),
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(8_000),
      });
      await response.body?.cancel();
      return response.ok;
    } catch {
      return false;
    }
  }
}
