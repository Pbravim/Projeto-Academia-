const HOST_LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;

/**
 * Endereço de um capturador local (Mailpit) para testar os fluxos que dependem de e-mail sem provedor.
 * Só vale fora de produção e só para esta máquina: em produção a variável é ignorada (e a subida
 * falha, ver `validarAmbienteDeProducao`), para nenhum código de acesso sair por um caminho de teste.
 */
export function capturadorLocalDeEmail(ambiente: NodeJS.ProcessEnv = process.env): string | null {
  const texto = ambiente.EMAIL_CAPTURA_LOCAL_URL?.trim();
  if (!texto || ambiente.NODE_ENV === 'production' || !URL.canParse(texto)) return null;
  const url = new URL(texto);
  if (url.protocol !== 'http:' || !HOST_LOCAL.test(url.hostname) || url.username || url.password) return null;
  return `${url.origin}/api/v1/send`;
}

async function entregar(url: string, headers: Record<string, string>, corpo: object): Promise<boolean> {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo),
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
    });
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
}

export async function sendResendMail(to: string, subject: string, message: string): Promise<boolean> {
  const captura = capturadorLocalDeEmail();
  if (captura) {
    return entregar(captura, {}, { From: { Email: 'teste@academia.local', Name: 'Academia (teste)' }, To: [{ Email: to }], Subject: subject, Text: message });
  }

  const apiKey = process.env.EMAIL_VERIFICATION_RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_VERIFICATION_FROM?.trim();
  if (!apiKey || !from) return false;

  return entregar('https://api.resend.com/emails', { Authorization: `Bearer ${apiKey}` }, { from, to: [to], subject, text: message });
}
