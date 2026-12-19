import { randomBytes } from 'node:crypto';

import { PRAZO_TOLERANCIA_DIAS } from '../assinatura-profissional/oferta-assinatura-profissional';
import type { CadastroProfissionalService } from '../cadastro-profissional/cadastro-profissional.service';
import type { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import type { PrismaService } from '../prisma/prisma.service';

import type { ConviteAcompanhamentoMailer } from './convite-acompanhamento.mailer';
import { ConviteAcompanhamentoService } from './convite-acompanhamento.service';

const DIA = 24 * 60 * 60 * 1_000;
const vigenciaInicio = new Date('2027-02-01T12:00:00.000Z');
const vigenciaFim = new Date('2027-03-01T12:00:00.000Z');
const apos = (dias: number, ms = 0) => new Date(vigenciaFim.getTime() + dias * DIA + ms);
const token = randomBytes(32).toString('hex');
const conta = { id: 'aluno', email: 'aluno@example.test', emailVerifiedAt: new Date('2027-01-01T00:00:00Z') };
const convite = { id: 'convite', personalId: 'personal', email: conta.email, expiraEm: apos(1_000), vinculo: null };

/** Mesmo desenho do fixture do spec do serviço, com a linha da assinatura respondida por tabela. */
function fixture({ assinatura = true, parAtivo = false } = {}) {
  const responder = (strings: TemplateStringsArray) => {
    const sql = strings.join('');
    if (sql.includes('assinaturas_profissionais')) return Promise.resolve(assinatura ? [{ vigenciaInicio, vigenciaFim, agora: new Date() }] : []);
    if (sql.includes('pg_advisory_xact_lock')) return Promise.resolve([{ locked: 1 }]);
    if (sql.includes('SELECT id FROM convites_acompanhamento')) return Promise.resolve([{ id: convite.id }]);
    if (sql.includes('email_verified_at')) return Promise.resolve([conta]);
    if (sql.includes('clock_timestamp')) return Promise.resolve([{ agora: new Date() }]);
    if (sql.includes('AS pendente')) return Promise.resolve([{ pendente: false }]);
    if (sql.includes('AS lotado')) return Promise.resolve([{ lotado: false }]);
    return Promise.resolve([{ anterior: false }]);
  };
  const conviteAcompanhamento = {
    findUnique: jest.fn().mockResolvedValue(convite),
    findUniqueOrThrow: jest.fn().mockResolvedValue(convite),
    update: jest.fn().mockResolvedValue(convite),
  };
  const vinculoAcompanhamento = {
    findFirst: jest.fn().mockResolvedValue(parAtivo ? { id: 'vinculo-ativo' } : null),
    findFirstOrThrow: jest.fn().mockResolvedValue({ id: 'vinculo' }),
  };
  const sessaoPrescrita = { findMany: jest.fn().mockResolvedValue([]) };
  const tx = {
    $queryRaw: jest.fn(responder), $executeRaw: jest.fn().mockResolvedValue(1),
    conviteAcompanhamento, vinculoAcompanhamento, sessaoPrescrita, retornoSessoes: { create: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    $queryRaw: jest.fn(responder), conviteAcompanhamento, vinculoAcompanhamento, sessaoPrescrita,
    $transaction: (callback: (client: typeof tx) => unknown) => callback(tx),
  };
  const profissionais = { consultar: jest.fn().mockResolvedValue({ pedido: { acessoProfissional: 'ATENDIMENTO', nome: 'Personal' } }) };
  const piloto = { exigirAtendimento: jest.fn().mockResolvedValue(undefined), podeAtender: jest.fn().mockResolvedValue(true) };
  const mailer = { send: jest.fn().mockResolvedValue(true) };
  const service = new ConviteAcompanhamentoService(
    prisma as unknown as PrismaService, profissionais as unknown as CadastroProfissionalService,
    piloto as unknown as PilotoProfissionalService, mailer as unknown as ConviteAcompanhamentoMailer,
  );
  return { service, tx, conviteAcompanhamento, mailer };
}

describe('Convites de acompanhamento com a Assinatura profissional', () => {
  afterEach(() => jest.useRealTimers());
  const em = (agora: Date) => jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] }).setSystemTime(agora);

  it('com assinatura vigente o personal emite convite e o aluno ativa o vínculo', async () => {
    em(apos(0, -1));
    const { service, tx, mailer } = fixture();
    await expect(service.enviar('personal', conta.email)).resolves.toEqual({ estado: 'enviado' });
    expect(mailer.send).toHaveBeenCalledTimes(1);
    await expect(service.consultar(conta, token)).resolves.toMatchObject({ estado: 'disponivel' });
    await expect(service.aceitar(conta.id, token)).resolves.toEqual({ estado: 'aceito', vinculoId: 'vinculo' });
    expect(tx.$executeRaw).toHaveBeenCalled();
  });

  it('quem nunca teve assinatura (piloto) emite e aceita como antes', async () => {
    em(apos(400));
    const { service } = fixture({ assinatura: false });
    await expect(service.enviar('personal', conta.email)).resolves.toEqual({ estado: 'enviado' });
    await expect(service.consultar(conta, token)).resolves.toMatchObject({ estado: 'disponivel' });
    await expect(service.aceitar(conta.id, token)).resolves.toEqual({ estado: 'aceito', vinculoId: 'vinculo' });
  });

  it('no prazo de tolerância, novo convite exige renovação: erro tipado, sem gravar nem enviar e-mail', async () => {
    em(apos(0));
    const { service, tx, mailer } = fixture();
    await expect(service.enviar('personal', conta.email)).rejects.toMatchObject({ status: 403, code: 'ASSINATURA_EXIGE_RENOVACAO' });
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it('no prazo de tolerância, convite já emitido não abre vínculo novo', async () => {
    em(apos(PRAZO_TOLERANCIA_DIAS, -1));
    const { service, tx, conviteAcompanhamento } = fixture();
    await expect(service.consultar(conta, token)).resolves.toEqual({ estado: 'personal-indisponivel' });
    await expect(service.aceitar(conta.id, token)).resolves.toEqual({ estado: 'personal-indisponivel' });
    // Só o lock do par roda: nenhum vínculo é inserido e o convite não é consumido.
    expect(tx.$executeRaw.mock.calls.map(([sql]) => (sql as string[]).join(''))).toEqual([expect.stringContaining('pg_advisory_xact_lock')]);
    expect(conviteAcompanhamento.update).not.toHaveBeenCalled();
  });

  it('no prazo de tolerância, o aceite de um par já ativo só registra o vínculo atual', async () => {
    em(apos(1));
    const { service, conviteAcompanhamento } = fixture({ parAtivo: true });
    // A prévia concorda com o aceite: par já ativo não abre vínculo novo, então segue disponível.
    await expect(service.consultar(conta, token)).resolves.toMatchObject({ estado: 'disponivel' });
    await expect(service.aceitar(conta.id, token)).resolves.toEqual({ estado: 'aceito', vinculoId: 'vinculo-ativo' });
    expect(conviteAcompanhamento.update).toHaveBeenCalledWith({
      where: { id: convite.id }, data: { aceitoEm: expect.any(Date), vinculoId: 'vinculo-ativo' },
    });
  });

  it('em consulta, a emissão é recusada com o código do modo de consulta', async () => {
    em(apos(PRAZO_TOLERANCIA_DIAS));
    const { service, tx } = fixture();
    await expect(service.enviar('personal', conta.email)).rejects.toMatchObject({ status: 403, code: 'ASSINATURA_EM_CONSULTA' });
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
});
