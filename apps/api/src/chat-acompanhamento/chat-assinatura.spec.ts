import { PRAZO_TOLERANCIA_DIAS } from '../assinatura-profissional/oferta-assinatura-profissional';
import type { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { ChatAcompanhamentoService } from './chat-acompanhamento.service';

const DIA = 24 * 60 * 60 * 1_000;
const vigenciaInicio = new Date('2027-02-01T12:00:00.000Z');
const vigenciaFim = new Date('2027-03-01T12:00:00.000Z');
const apos = (dias: number, ms = 0) => new Date(vigenciaFim.getTime() + dias * DIA + ms);
const dados = { tentativaId: 'ea71e13d-339f-4959-aae4-e482f4ab0f66', texto: 'Bom dia' };
const enviadaEm = new Date('2027-03-02T14:00:00Z');
const persistida = { id: 'mensagem', autor: 'aluno', texto: dados.texto, enviadaEm, removidaEm: null } as const;

function montar({ assinatura = true, personalPodeAtender = true } = {}) {
  const tx = {
    $queryRaw: jest.fn((partes: TemplateStringsArray) => Promise.resolve(
      partes.join('?').includes('assinaturas_profissionais')
        ? (assinatura ? [{ vigenciaInicio, vigenciaFim }] : [])
        : [{ encerradoEm: null }],
    )),
    vinculoAcompanhamento: { findFirst: jest.fn().mockResolvedValue({ personalId: 'personal' }) },
    pushEvento: { create: jest.fn() },
    conversaAcompanhamento: { findUnique: jest.fn().mockResolvedValue({ vinculoId: 'vinculo' }) },
    mensagemAcompanhamento: {
      createMany: jest.fn().mockResolvedValue({ count: 1 }), findUniqueOrThrow: jest.fn().mockResolvedValue(persistida),
      findMany: jest.fn().mockResolvedValue([persistida]),
    },
  };
  const prisma = { ...tx, $transaction: jest.fn((callback: (t: typeof tx) => unknown) => callback(tx)) };
  const vinculos = { exigirAcompanhamentoDoPersonal: jest.fn().mockResolvedValue({ alunoId: 'aluno', personalId: 'personal' }) };
  const piloto = { podeAtender: jest.fn().mockResolvedValue(personalPodeAtender) };
  const service = new ChatAcompanhamentoService(
    prisma as unknown as PrismaService, vinculos as unknown as VinculoAcompanhamentoPolicy, piloto as unknown as PilotoProfissionalService,
  );
  return { service, tx };
}

describe('Chat de acompanhamento com a assinatura do personal', () => {
  afterEach(() => jest.useRealTimers());
  const em = (agora: Date) => jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] }).setSystemTime(agora);

  it('no prazo de tolerância o aluno segue enviando e a conversa não traz motivo de leitura', async () => {
    em(apos(PRAZO_TOLERANCIA_DIAS, -1));
    const { service, tx } = montar();
    const pagina = await service.consultar('aluno', 'aluno', 'vinculo');
    expect(pagina).toMatchObject({ estado: 'ativo', podeEnviar: true });
    expect(pagina).not.toHaveProperty('motivoSomenteLeitura');
    await expect(service.enviar('aluno', 'aluno', 'vinculo', dados)).resolves.toMatchObject({ id: 'mensagem' });
    expect(tx.mensagemAcompanhamento.createMany).toHaveBeenCalledTimes(1);
  });

  it('em consulta o aluno lê a conversa, vê o motivo e não envia', async () => {
    em(apos(PRAZO_TOLERANCIA_DIAS));
    const { service, tx } = montar();
    await expect(service.consultar('aluno', 'aluno', 'vinculo')).resolves.toMatchObject({
      estado: 'ativo', podeEnviar: false, motivoSomenteLeitura: 'ASSINATURA_EM_CONSULTA', mensagens: [{ id: 'mensagem' }],
    });
    await expect(service.enviar('aluno', 'aluno', 'vinculo', dados)).rejects.toMatchObject({
      status: 403, code: 'ASSINATURA_EM_CONSULTA',
    });
    expect(tx.mensagemAcompanhamento.createMany).not.toHaveBeenCalled();
    expect(tx.pushEvento.create).not.toHaveBeenCalled();
  });

  it('em consulta o personal lê a conversa e recebe o motivo da suspensão', async () => {
    em(apos(PRAZO_TOLERANCIA_DIAS));
    const { service } = montar({ personalPodeAtender: false });
    await expect(service.consultar('personal', 'personal', 'vinculo')).resolves.toMatchObject({
      estado: 'ativo', podeEnviar: false, motivoSomenteLeitura: 'ASSINATURA_EM_CONSULTA', mensagens: [{ id: 'mensagem' }],
    });
  });

  it('sem assinatura, a conversa segue como antes para as duas partes', async () => {
    em(apos(400));
    const { service } = montar({ assinatura: false, personalPodeAtender: false });
    // Personal sem habilitação (ex.: CIP vencida): somente leitura, mas sem motivo de assinatura.
    const doPersonal = await service.consultar('personal', 'personal', 'vinculo');
    expect(doPersonal).toMatchObject({ podeEnviar: false });
    expect(doPersonal).not.toHaveProperty('motivoSomenteLeitura');
    const doAluno = await service.consultar('aluno', 'aluno', 'vinculo');
    expect(doAluno).toMatchObject({ podeEnviar: true });
    expect(doAluno).not.toHaveProperty('motivoSomenteLeitura');
    await expect(service.enviar('aluno', 'aluno', 'vinculo', dados)).resolves.toMatchObject({ id: 'mensagem' });
  });
});
