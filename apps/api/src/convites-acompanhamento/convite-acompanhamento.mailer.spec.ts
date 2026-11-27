import { randomBytes } from 'node:crypto';

import { ConviteAcompanhamentoMailer } from './convite-acompanhamento.mailer';

describe('ConviteAcompanhamentoMailer', () => {
  const originalEnv = process.env;
  const mailer = new ConviteAcompanhamentoMailer();
  const token = randomBytes(32).toString('hex');
  const email = 'aluno@example.test';

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      CONVITE_ACOMPANHAMENTO_URL: 'https://api.example.test/api/v1/convites-acompanhamento/abrir',
      EMAIL_VERIFICATION_FROM: 'academia@example.test',
      EMAIL_VERIFICATION_RESEND_API_KEY: randomBytes(20).toString('hex'),
    };
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it.each(['', 'inválida', 'http://api.example.test', 'https://api.example.test/?token=x'])(
    'devolve falha para URL base %s e não entrega',
    async (base) => {
      process.env.CONVITE_ACOMPANHAMENTO_URL = base;
      const fetchMock = jest.spyOn(global, 'fetch');
      expect(await mailer.send(email, token)).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('envia uma mensagem pelo transporte existente e coloca a credencial somente em seu fragmento', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(null, { status: 202 }));
    expect(await mailer.send(email, token)).toBe(true);
    const [[url, init]] = fetchMock.mock.calls;
    expect(url).toBe('https://api.resend.com/emails');
    expect(init?.redirect).toBe('error');
    const body = JSON.parse(init?.body as string);
    expect(body).toMatchObject({ from: process.env.EMAIL_VERIFICATION_FROM, to: [email] });
    expect(body.text).toContain(`${process.env.CONVITE_ACOMPANHAMENTO_URL}#token=${token}`);
    expect(body.text).toContain('72 horas');
  });
});
