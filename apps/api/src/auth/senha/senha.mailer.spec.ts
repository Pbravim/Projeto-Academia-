import { randomBytes } from 'node:crypto';

import { SenhaMailer } from './senha.mailer';

const para = 'conta@example.test';
const codigo = randomBytes(12).toString('hex');

describe('SenhaMailer', () => {
  let buscar: jest.SpyInstance;

  beforeEach(() => {
    jest.replaceProperty(process, 'env', {
      ...process.env,
      EMAIL_VERIFICATION_RESEND_API_KEY: randomBytes(9).toString('hex'),
      EMAIL_VERIFICATION_FROM: 'Academia <contato@example.test>',
    });
    buscar = jest.spyOn(globalThis, 'fetch');
  });
  afterEach(() => jest.restoreAllMocks());

  it('manda o código só no corpo, com a validade, pelo mesmo remetente da confirmação de e-mail', async () => {
    buscar.mockResolvedValue(new Response('{}', { status: 200 }));
    await expect(new SenhaMailer().enviar(para, codigo)).resolves.toBe(true);
    const corpo = JSON.parse(buscar.mock.calls[0][1].body);
    expect(corpo).toMatchObject({ to: [para], text: expect.stringContaining(`\n${codigo}\n`) });
    expect(corpo.text).toContain('15 minutos');
    expect(corpo.subject).not.toContain(codigo);
  });

  it('informa a falha do provedor', async () => {
    buscar.mockResolvedValue(new Response(null, { status: 429 }));
    await expect(new SenhaMailer().enviar(para, codigo)).resolves.toBe(false);
  });
});
