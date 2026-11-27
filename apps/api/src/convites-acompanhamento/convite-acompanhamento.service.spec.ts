import { createHash, randomBytes } from 'node:crypto';

import { ForbiddenException } from '@nestjs/common';

import type { CadastroProfissionalService } from '../cadastro-profissional/cadastro-profissional.service';
import type { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import type { PrismaService } from '../prisma/prisma.service';

import type { ConviteAcompanhamentoMailer } from './convite-acompanhamento.mailer';
import { ConviteAcompanhamentoService } from './convite-acompanhamento.service';

const token = randomBytes(32).toString('hex');
const conta = { id: 'aluno', email: 'aluno@example.test', emailVerifiedAt: new Date() };
const convite = {
  id: 'convite', personalId: 'personal', email: conta.email, expiraEm: new Date(Date.now() + 60_000), vinculo: null,
};

function fixture() {
  const conviteAcompanhamento = {
    create: jest.fn().mockResolvedValue(convite),
    findUnique: jest.fn().mockResolvedValue(convite),
    findUniqueOrThrow: jest.fn().mockResolvedValue(convite),
    update: jest.fn().mockResolvedValue(convite),
  };
  const tx = {
    $queryRaw: jest.fn().mockResolvedValueOnce([{ id: convite.id }]).mockResolvedValueOnce([conta]),
    $executeRaw: jest.fn().mockResolvedValue(1),
    conviteAcompanhamento,
    vinculoAcompanhamento: { findFirstOrThrow: jest.fn().mockResolvedValue({ id: 'vinculo' }) },
  };
  const prisma = { conviteAcompanhamento, $transaction: (callback: (client: typeof tx) => unknown) => callback(tx) };
  const profissionais = {
    consultar: jest.fn().mockResolvedValue({ pedido: { acessoProfissional: 'ATENDIMENTO', nome: 'Personal' } }),
  };
  const piloto = {
    exigirAtendimento: jest.fn().mockResolvedValue(undefined),
    podeAtender: jest.fn().mockResolvedValue(true),
  };
  const mailer = { send: jest.fn().mockResolvedValue(true) };
  const service = new ConviteAcompanhamentoService(
    prisma as unknown as PrismaService,
    profissionais as unknown as CadastroProfissionalService,
    piloto as unknown as PilotoProfissionalService,
    mailer as unknown as ConviteAcompanhamentoMailer,
  );
  return { service, tx, conviteAcompanhamento, profissionais, piloto, mailer };
}

describe('ConviteAcompanhamentoService', () => {
  it('emite credencial e expiração, persiste só o hash e reflete falha de entrega', async () => {
    const { service, tx, conviteAcompanhamento, mailer, piloto } = fixture();
    mailer.send.mockResolvedValueOnce(false);
    expect(await service.enviar('personal', conta.email)).toEqual({ estado: 'falha-entrega' });
    expect(await service.enviar('personal', conta.email)).toEqual({ estado: 'enviado' });
    expect(piloto.exigirAtendimento).toHaveBeenCalledWith('personal', tx);
    const [[email, credencial]] = mailer.send.mock.calls;
    const { data } = conviteAcompanhamento.create.mock.calls[0][0];
    expect(email).toBe(conta.email);
    expect(data.tokenHash).toBe(createHash('sha256').update(credencial).digest('hex'));
    expect(data.expiraEm.getTime() - data.criadoEm.getTime()).toBe(72 * 3_600_000);
    expect(JSON.stringify(data)).not.toContain(credencial);
  });

  it('recusa emissão sem atendimento liberado antes de persistir ou enviar', async () => {
    const { service, conviteAcompanhamento, mailer, piloto } = fixture();
    piloto.exigirAtendimento.mockRejectedValueOnce(new ForbiddenException());
    await expect(service.enviar('personal', conta.email)).rejects.toBeInstanceOf(ForbiddenException);
    expect(conviteAcompanhamento.create).not.toHaveBeenCalled();
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it.each([
    [null, conta, 'invalido'],
    [convite, { ...conta, id: 'personal' }, 'invalido'],
    [convite, { ...conta, email: 'outro@example.test' }, 'conta-incorreta'],
    [{ ...convite, vinculo: { id: 'vinculo', alunoId: 'outro' } }, conta, 'conta-incorreta'],
    [{ ...convite, expiraEm: new Date(0) }, conta, 'expirado'],
    [convite, { ...conta, emailVerifiedAt: null }, 'confirmar-email'],
  ] as const)('consulta e devolve a situação %s, %s, %s', async (registro, usuario, estado) => {
    const { service, conviteAcompanhamento, profissionais } = fixture();
    conviteAcompanhamento.findUnique.mockResolvedValueOnce(registro);
    expect(await service.consultar(usuario, token)).toEqual({ estado });
    expect(profissionais.consultar).not.toHaveBeenCalled();
  });

  it('consulta os dados do personal quando o convite está disponível', async () => {
    const { service, piloto, profissionais } = fixture();
    expect(await service.consultar(conta, token)).toEqual({
      estado: 'disponivel', expiraEm: convite.expiraEm.toISOString(), personal: 'Personal',
    });
    piloto.podeAtender.mockResolvedValueOnce(false);
    expect(await service.consultar(conta, token)).toEqual({ estado: 'personal-indisponivel' });
    profissionais.consultar.mockResolvedValueOnce({ pedido: { acessoProfissional: 'CONSULTA' } });
    expect(await service.consultar(conta, token)).toEqual({ estado: 'personal-indisponivel' });
  });

  it('retorna o resultado anterior sem consumir de novo', async () => {
    const { service, tx, conviteAcompanhamento } = fixture();
    conviteAcompanhamento.findUniqueOrThrow.mockResolvedValueOnce({
      ...convite, expiraEm: new Date(0), vinculo: { id: 'vinculo', alunoId: conta.id },
    });
    expect(await service.aceitar(conta.id, token)).toEqual({ estado: 'aceito', vinculoId: 'vinculo' });
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(conviteAcompanhamento.update).not.toHaveBeenCalled();
  });

  it('consome com a mesma transação que autoriza o atendimento e ativa o vínculo', async () => {
    const { service, tx, conviteAcompanhamento, piloto } = fixture();
    expect(await service.aceitar(conta.id, token)).toEqual({ estado: 'aceito', vinculoId: 'vinculo' });
    expect(piloto.podeAtender).toHaveBeenCalledWith('personal', tx);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(conviteAcompanhamento.update).toHaveBeenCalledWith({
      where: { id: convite.id }, data: { aceitoEm: expect.any(Date), vinculoId: 'vinculo' },
    });
  });

  it('conserva o convite para outra tentativa quando o personal está sem acesso ao atendimento', async () => {
    const { service, tx, conviteAcompanhamento, piloto } = fixture();
    piloto.podeAtender.mockResolvedValueOnce(false);
    expect(await service.aceitar(conta.id, token)).toEqual({ estado: 'personal-indisponivel' });
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    expect(conviteAcompanhamento.update).not.toHaveBeenCalled();
  });
});
