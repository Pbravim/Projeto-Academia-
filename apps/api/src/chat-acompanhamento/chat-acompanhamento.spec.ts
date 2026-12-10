import { ConflictException, NotFoundException } from '@nestjs/common';

import type { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { ChatAcompanhamentoController } from './chat-acompanhamento.controller';
import { ChatAcompanhamentoService } from './chat-acompanhamento.service';

const dados = { tentativaId: 'EA71E13D-339F-4959-AAE4-E482F4AB0F66', texto: 'Bom dia' };
const enviadaEm = new Date('2026-12-02T14:00:00Z');
const persistida = { id: 'mensagem', autor: 'aluno', texto: dados.texto, enviadaEm, removidaEm: null } as const;
const registro = { ...persistida, enviadaEm: enviadaEm.toISOString(), removidaEm: null };

function simularChat() {
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([{ encerradoEm: null }]),
    vinculoAcompanhamento: { findUniqueOrThrow: jest.fn().mockResolvedValue({
      alunoId: 'aluno', iniciadoEm: enviadaEm, personal: { name: 'Ana', cadastroProfissional: { nome: 'Ana CREF' } },
    }), findFirst: jest.fn().mockResolvedValue({ personalId: 'personal' }) },
    pushEvento: { create: jest.fn() },
    conversaAcompanhamento: {
      findFirst: jest.fn(), findUnique: jest.fn().mockResolvedValue({ vinculoId: 'vinculo' }),
      createMany: jest.fn(), findMany: jest.fn(),
    },
    mensagemAcompanhamento: {
      createMany: jest.fn().mockResolvedValue({ count: 1 }), findUniqueOrThrow: jest.fn().mockResolvedValue(persistida),
      findMany: jest.fn().mockResolvedValue([persistida]), findFirst: jest.fn(),
    },
  };
  const prisma = { ...tx, $transaction: jest.fn((callback) => callback(tx)) };
  const vinculos = { exigirAcompanhamentoDoPersonal: jest.fn().mockResolvedValue({ alunoId: 'aluno', personalId: 'personal' }) };
  const piloto = { podeAtender: jest.fn().mockResolvedValue(true) };
  const service = new ChatAcompanhamentoService(
    prisma as unknown as PrismaService, vinculos as unknown as VinculoAcompanhamentoPolicy, piloto as unknown as PilotoProfissionalService,
  );
  const push = { registrar: jest.fn(), revogar: jest.fn() };
  return { tx, vinculos, piloto, push, controller: new ChatAcompanhamentoController(service, push as never) };
}

describe('Chat de acompanhamento', () => {
  it('retorna a mensagem da tentativa no escopo da conversa e do autor', async () => {
    const { controller, tx, vinculos } = simularChat();
    await expect(controller.enviar({ id: 'aluno' }, 'aluno', 'vinculo', dados)).resolves.toEqual(registro);
    expect(vinculos.exigirAcompanhamentoDoPersonal).not.toHaveBeenCalled();
    const tentativa = { vinculoId: 'vinculo', autor: 'aluno', tentativaId: dados.tentativaId.toLowerCase() };
    expect(tx.mensagemAcompanhamento.createMany).toHaveBeenCalledWith({ skipDuplicates: true, data: { ...tentativa, texto: dados.texto } });
    expect(tx.mensagemAcompanhamento.findUniqueOrThrow).toHaveBeenCalledWith({ where: { vinculoId_autor_tentativaId: tentativa } });
    expect(tx.pushEvento.create).toHaveBeenCalledWith({ data: { mensagemId: persistida.id, destinatarioId: 'personal' } });
    expect(tx.conversaAcompanhamento.createMany).not.toHaveBeenCalled();
  });

  it('não cria intenção de push quando a tentativa já estava persistida', async () => {
    const { controller, tx } = simularChat();
    tx.mensagemAcompanhamento.createMany.mockResolvedValueOnce({ count: 0 });
    await controller.enviar({ id: 'aluno' }, 'aluno', 'vinculo', dados);
    expect(tx.pushEvento.create).not.toHaveBeenCalled();
  });

  it('mantém o histórico do aluno separado do registro do vínculo', async () => {
    const { controller, tx, vinculos } = simularChat();
    tx.conversaAcompanhamento.findUnique.mockResolvedValue(null);
    await controller.enviar({ id: 'personal' }, 'personal', 'vinculo', dados);
    expect(vinculos.exigirAcompanhamentoDoPersonal).toHaveBeenCalledWith(tx, 'personal', 'vinculo', 'atendimento');
    const abertura = { vinculoId: 'vinculo', vinculoAtualId: 'vinculo', iniciadoEm: enviadaEm, nomePersonal: 'Ana CREF' };
    expect(tx.conversaAcompanhamento.createMany).toHaveBeenCalledWith({ skipDuplicates: true, data: { ...abertura, alunoId: 'aluno' } });
    tx.$queryRaw.mockResolvedValue([]);
    tx.conversaAcompanhamento.findFirst.mockResolvedValue(abertura);
    tx.conversaAcompanhamento.findMany.mockResolvedValue([{
      vinculoId: 'vinculo', nomePersonal: 'Ana CREF', iniciadoEm: enviadaEm,
    }]);
    await expect(controller.historicos({ id: 'aluno' })).resolves.toEqual([{
      vinculoId: 'vinculo', nomePersonal: 'Ana CREF', iniciadoEm: enviadaEm.toISOString(),
    }]);
    await expect(controller.consultar({ id: 'aluno' }, 'aluno', 'vinculo', {})).resolves.toEqual({
      estado: 'encerrado', podeEnviar: false, mensagens: [registro], anterior: null,
    });
    expect(tx.conversaAcompanhamento.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { vinculoId: 'vinculo', alunoId: 'aluno', vinculoAtualId: null },
    }));
  });

  it('checa a permissão antes de ler mensagens e rejeita cursor de outro vínculo', async () => {
    const { controller, tx, vinculos, piloto } = simularChat();
    vinculos.exigirAcompanhamentoDoPersonal.mockRejectedValueOnce(new NotFoundException());
    await expect(controller.consultar({ id: 'personal' }, 'personal', 'vinculo', {})).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.mensagemAcompanhamento.findMany).not.toHaveBeenCalled();
    await expect(controller.consultar({ id: 'aluno' }, 'aluno', 'vinculo', { anterior: 'outra-conversa' }))
      .rejects.toBeInstanceOf(NotFoundException);
    expect(tx.mensagemAcompanhamento.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'outra-conversa', vinculoId: 'vinculo' },
    }));
    piloto.podeAtender.mockResolvedValue(false);
    await expect(controller.consultar({ id: 'personal' }, 'personal', 'vinculo', {})).resolves.toEqual({
      estado: 'ativo', podeEnviar: false, mensagens: [registro], anterior: null,
    });
  });

  it('bloqueia o envio quando o vínculo encerra e detecta texto divergente na mesma tentativa', async () => {
    const { controller, tx } = simularChat();
    tx.$queryRaw.mockResolvedValueOnce([{ encerradoEm: enviadaEm }]);
    await expect(controller.enviar({ id: 'aluno' }, 'aluno', 'vinculo', dados)).rejects.toBeInstanceOf(ConflictException);
    expect(tx.mensagemAcompanhamento.createMany).not.toHaveBeenCalled();
    await expect(controller.enviar({ id: 'aluno' }, 'aluno', 'vinculo', { ...dados, texto: 'Outro texto' }))
      .rejects.toBeInstanceOf(ConflictException);
    tx.$queryRaw.mockResolvedValueOnce([]);
    await expect(controller.enviar({ id: 'aluno' }, 'aluno', 'vinculo', dados)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('remove mensagem autoral com marcador e permite replay apenas dentro da janela', async () => {
    const { controller, tx, vinculos } = simularChat();
    const removidaEm = new Date('2026-12-02T14:10:00Z');
    const removida = { ...persistida, texto: '', removidaEm };
    tx.$queryRaw.mockReset()
      .mockResolvedValueOnce([persistida])
      .mockResolvedValueOnce([{ vigente: true }])
      .mockResolvedValueOnce([removida]);

    await expect(controller.remover({ id: 'personal' }, 'personal', 'vinculo', 'mensagem')).resolves.toEqual({
      id: persistida.id, autor: persistida.autor, texto: 'Mensagem removida', enviadaEm: enviadaEm.toISOString(), removidaEm: removidaEm.toISOString(),
    });
    expect(vinculos.exigirAcompanhamentoDoPersonal).toHaveBeenCalledWith(tx, 'personal', 'vinculo', 'atendimento');
    expect(tx.$queryRaw).toHaveBeenCalledTimes(3);

    tx.$queryRaw.mockReset().mockResolvedValueOnce([removida]).mockResolvedValueOnce([{ vigente: true }]);
    await expect(controller.remover({ id: 'personal' }, 'personal', 'vinculo', 'mensagem')).resolves.toMatchObject({
      id: 'mensagem', texto: 'Mensagem removida', removidaEm: removidaEm.toISOString(),
    });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it('recusa remoção fora da autoria, conversa ou prazo', async () => {
    const { controller, tx } = simularChat();
    tx.$queryRaw.mockReset().mockResolvedValueOnce([]);
    await expect(controller.remover({ id: 'personal' }, 'personal', 'vinculo', 'mensagem-alheia'))
      .rejects.toBeInstanceOf(NotFoundException);

    tx.$queryRaw.mockReset().mockResolvedValueOnce([persistida]).mockResolvedValueOnce([{ vigente: false }]);
    await expect(controller.remover({ id: 'personal' }, 'personal', 'vinculo', 'mensagem'))
      .rejects.toMatchObject({ response: { code: 'JANELA_REMOVER_EXPIRADA' } });
  });
});
