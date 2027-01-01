import { randomBytes } from 'node:crypto';

import { validarAmbienteDeProducao } from '../configuracao';

import { capturadorLocalDeEmail, sendResendMail } from './resend-mail';

describe('capturador local de e-mail', () => {
  let fetchFn: jest.SpyInstance;

  const comAmbiente = (extra: NodeJS.ProcessEnv) => {
    jest.replaceProperty(process, 'env', {
      ...process.env, NODE_ENV: 'test', EMAIL_VERIFICATION_RESEND_API_KEY: '', EMAIL_VERIFICATION_FROM: '', ...extra,
    });
  };

  beforeEach(() => { fetchFn = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 })); });
  afterEach(() => jest.restoreAllMocks());

  it('entrega ao capturador desta máquina, sem chave de provedor', async () => {
    comAmbiente({ EMAIL_CAPTURA_LOCAL_URL: 'http://localhost:8025' });
    await expect(sendResendMail('conta@example.test', 'Assunto', 'corpo com código')).resolves.toBe(true);
    const [[url, init]] = fetchFn.mock.calls;
    expect(url).toBe('http://localhost:8025/api/v1/send');
    expect(init.headers).not.toHaveProperty('Authorization');
    expect(JSON.parse(init.body)).toMatchObject({ To: [{ Email: 'conta@example.test' }], Subject: 'Assunto', Text: 'corpo com código' });
  });

  it.each([
    ['em produção', { NODE_ENV: 'production', EMAIL_CAPTURA_LOCAL_URL: 'http://localhost:8025' }],
    ['fora desta máquina', { EMAIL_CAPTURA_LOCAL_URL: 'http://mail.example.test:8025' }],
    ['com HTTPS ou credenciais', { EMAIL_CAPTURA_LOCAL_URL: 'http://usuario:senha@localhost:8025' }],
    ['com texto que não é URL', { EMAIL_CAPTURA_LOCAL_URL: 'mailpit' }],
  ])('é ignorado %s: sem provedor, nada sai', async (_caso, extra) => {
    comAmbiente(extra);
    expect(capturadorLocalDeEmail()).toBeNull();
    await expect(sendResendMail('conta@example.test', 'Assunto', 'corpo')).resolves.toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('a subida em produção falha se o capturador estiver configurado', () => {
    const producao = {
      NODE_ENV: 'production', DATABASE_URL: 'postgresql://u:s@banco:5432/app', JWT_ACCESS_SECRET: randomBytes(32).toString('hex'),
    };
    expect(() => validarAmbienteDeProducao(producao)).not.toThrow();
    expect(() => validarAmbienteDeProducao({ ...producao, EMAIL_CAPTURA_LOCAL_URL: 'http://localhost:8025' })).toThrow('EMAIL_CAPTURA_LOCAL_URL');
  });
});
