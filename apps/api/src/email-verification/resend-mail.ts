export async function sendResendMail(to: string, subject: string, message: string): Promise<boolean> {
  const apiKey = process.env.EMAIL_VERIFICATION_RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_VERIFICATION_FROM?.trim();
  if (!apiKey || !from) return false;

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text: message }),
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
    });
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
}
