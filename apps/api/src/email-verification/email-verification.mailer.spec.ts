import { randomBytes } from 'node:crypto';

import { EmailVerificationMailer } from './email-verification.mailer';

const recipient = 'conta@example.test';
const from = 'Academia <contato@example.test>';
const apiKey = randomBytes(9).toString('hex');
const code = randomBytes(12).toString('hex');

describe('EmailVerificationMailer', () => {
  const mailer = new EmailVerificationMailer();
  let fetchFn: jest.SpyInstance;

  beforeEach(() => {
    jest.replaceProperty(process, 'env', {
      ...process.env,
      EMAIL_VERIFICATION_RESEND_API_KEY: apiKey,
      EMAIL_VERIFICATION_FROM: from,
    });
    fetchFn = jest.spyOn(globalThis, 'fetch');
  });

  afterEach(() => jest.restoreAllMocks());

  it('sends the code only in the email body through the configured provider', async () => {
    fetchFn.mockResolvedValue(new Response('{}', { status: 200 }));
    await expect(mailer.send(recipient, code)).resolves.toBe(true);
    const [[url, init]] = fetchFn.mock.calls;
    expect(url).toBe('https://api.resend.com/emails');
    expect(init).toMatchObject({ method: 'POST', headers: { Authorization: `Bearer ${apiKey}` }, redirect: 'error' });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(init.body)).toMatchObject({ from, to: [recipient], text: expect.stringContaining(`\n${code}\n`) });
  });

  it('reports missing configuration without calling the network', async () => {
    delete process.env.EMAIL_VERIFICATION_FROM;
    await expect(mailer.send(recipient, code)).resolves.toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('reports both provider rejection and transport errors as delivery failure', async () => {
    fetchFn.mockResolvedValueOnce(new Response(null, { status: 429 })).mockRejectedValueOnce(new Error('Timed out'));
    await expect(mailer.send(recipient, code)).resolves.toBe(false);
    await expect(mailer.send(recipient, code)).resolves.toBe(false);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});
