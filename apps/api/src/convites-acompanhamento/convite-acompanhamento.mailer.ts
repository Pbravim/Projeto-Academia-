import { Injectable } from '@nestjs/common';

import { sendResendMail } from '../email-verification/resend-mail';

export const CONVITE_VALIDADE_HORAS = 72;
export const CONVITE_TOKEN = /^[a-f0-9]{64}$/;

function linkDoConvite(token: string): string | null {
  const base = process.env.CONVITE_ACOMPANHAMENTO_URL?.trim();
  if (!base || !URL.canParse(base)) return null;
  const url = new URL(base);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
  url.hash = `token=${token}`;
  return url.href;
}

@Injectable()
export class ConviteAcompanhamentoMailer {
  send(email: string, token: string): Promise<boolean> {
    const link = linkDoConvite(token);
    if (!link) return Promise.resolve(false);
    return sendResendMail(email, 'Convite de acompanhamento / Coaching invitation', [
      'Um personal trainer convidou você para acompanhamento no Projeto Academia.',
      'A personal trainer invited you to coaching in Projeto Academia.',
      '',
      link,
      '',
      `Abra o app e use a conta com este e-mail. O convite expira em ${CONVITE_VALIDADE_HORAS} horas.`,
      `Open the app and use the account for this email. This invitation expires in ${CONVITE_VALIDADE_HORAS} hours.`,
    ].join('\n'));
  }
}
