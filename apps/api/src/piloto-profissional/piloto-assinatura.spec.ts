import type { Prisma } from '@prisma/client';

import { PRAZO_TOLERANCIA_DIAS } from '../assinatura-profissional/oferta-assinatura-profissional';
import type { CadastroProfissionalService } from '../cadastro-profissional/cadastro-profissional.service';
import type { PrismaService } from '../prisma/prisma.service';

import { PilotoProfissionalService } from './piloto-profissional.service';

const DIA = 24 * 60 * 60 * 1_000;
const personal = 'personal-1';
const vigenciaInicio = new Date('2027-02-01T12:00:00.000Z');
const vigenciaFim = new Date('2027-03-01T12:00:00.000Z');
const apos = (dias: number, ms = 0) => new Date(vigenciaFim.getTime() + dias * DIA + ms);

/** Banco falso que responde por tabela: habilitação do piloto e a linha (ou não) da assinatura. */
function montar({ assinatura = true, liberado = true, cipVigente = true } = {}) {
  const lidas: string[] = [];
  const $queryRaw = jest.fn((partes: TemplateStringsArray) => {
    const sql = partes.join('?');
    if (sql.includes('assinaturas_profissionais')) {
      lidas.push('assinatura');
      return Promise.resolve(assinatura ? [{ vigenciaInicio, vigenciaFim, agora: new Date() }] : []);
    }
    if (sql.includes('liberacoes_piloto_profissional')) return Promise.resolve(liberado ? [{ id: 1 }] : []);
    return Promise.resolve([{ id: 'cadastro' }]);
  });
  const user = { findFirst: jest.fn(() => Promise.resolve(liberado ? { cadastroProfissional: { estado: 'APROVADO', aprovadoEm: null } } : null)) };
  const tx = { $queryRaw, user } as unknown as Prisma.TransactionClient;
  const prisma = { $queryRaw, user };
  const cadastro = { podeAtender: jest.fn(() => Promise.resolve(cipVigente)) };
  const service = new PilotoProfissionalService(prisma as unknown as PrismaService, cadastro as unknown as CadastroProfissionalService);
  return { service, tx, lidas };
}

describe('PilotoProfissional com Assinatura profissional', () => {
  afterEach(() => jest.useRealTimers());
  const em = (agora: Date) => jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] }).setSystemTime(agora);

  it('quem nunca teve assinatura atende como antes, dentro e fora da transação', async () => {
    em(apos(400));
    const { service, tx } = montar({ assinatura: false });
    await expect(service.podeAtender(personal, tx)).resolves.toBe(true);
    await expect(service.podeAtender(personal)).resolves.toBe(true);
    await expect(service.exigirAtendimento(personal, tx)).resolves.toBeUndefined();
  });

  it('com assinatura vigente e durante todo o prazo de tolerância o atendimento continua', async () => {
    const { service, tx } = montar();
    em(apos(-1));
    await expect(service.exigirAtendimento(personal, tx)).resolves.toBeUndefined();
    em(apos(0));
    await expect(service.podeAtender(personal, tx)).resolves.toBe(true);
    // Último instante do dia 7.
    em(apos(PRAZO_TOLERANCIA_DIAS, -1));
    await expect(service.podeAtender(personal, tx)).resolves.toBe(true);
    await expect(service.podeAtender(personal)).resolves.toBe(true);
    await expect(service.exigirAtendimento(personal, tx)).resolves.toBeUndefined();
  });

  it('no dia 8 a área entra em consulta: atendimento recusado com erro tipado', async () => {
    em(apos(PRAZO_TOLERANCIA_DIAS));
    const { service, tx } = montar();
    await expect(service.podeAtender(personal, tx)).resolves.toBe(false);
    await expect(service.podeAtender(personal)).resolves.toBe(false);
    await expect(service.exigirAtendimento(personal, tx)).rejects.toMatchObject({
      status: 403, code: 'ASSINATURA_EM_CONSULTA',
      response: { statusCode: 403, code: 'ASSINATURA_EM_CONSULTA', message: expect.any(String) },
    });
  });

  it('a leitura da área profissional não depende da assinatura', async () => {
    em(apos(400));
    const { service, tx, lidas } = montar();
    await expect(service.exigirAcesso(personal, tx)).resolves.toBeUndefined();
    await expect(service.exigirAcesso(personal)).resolves.toBeUndefined();
    expect(lidas).toEqual([]);
  });

  it.each([
    ['sem liberação do piloto', { liberado: false }],
    ['sem CIP vigente', { cipVigente: false }],
  ])('%s, mantém a recusa de habilitação, sem código de assinatura e sem ler a assinatura', async (_caso, opcoes) => {
    em(apos(400));
    const { service, tx, lidas } = montar(opcoes);
    await expect(service.podeAtender(personal, tx)).resolves.toBe(false);
    const erro = await service.exigirAtendimento(personal, tx).catch((e: unknown) => e);
    expect(erro).toMatchObject({ status: 403 });
    expect(erro).not.toHaveProperty('code');
    expect(lidas).toEqual([]);
  });
});
