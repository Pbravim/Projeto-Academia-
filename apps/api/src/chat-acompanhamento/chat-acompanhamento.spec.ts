import { ConflictException, NotFoundException } from '@nestjs/common';

import type { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { ChatAcompanhamentoController } from './chat-acompanhamento.controller';
import { ChatAcompanhamentoService } from './chat-acompanhamento.service';

const dados = { tentativaId: 'EA71E13D-339F-4959-AAE4-E482F4AB0F66', texto: 'Bom dia' };
const enviadaEm = new Date('2026-12-02T14:00:00Z');
const persistida = { id: 'mensagem', autor: 'aluno', texto: dados.texto, enviadaEm } as const;
const registro = { ...persistida, enviadaEm: enviadaEm.toISOString() };

function simularChat() {
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([{ encerradoEm: null }]),
    vinculoAcompanhamento: { findUniqueOrThrow: jest.fn().mockResolvedValue({
      alunoId: 'aluno', iniciadoEm: enviadaEm, personal: { name: 'Ana', cadastroProfissional: { nome: 'Ana CREF' } },
    }) },
    conversaAcompanhamento: {
      findFirst: jest.fn(), findUnique: jest.fn().mockResolvedValue({ vinculoId: 'vinculo' }),
      createMany: jest.fn(), findMany: jest.fn(),
    },
    mensagemAcompanhamento: {
      createMany: jest.fn(), findUniqueOrThrow: jest.fn().mockResolvedValue(persistida),
      findMany: jest.fn().mockResolvedValue([persistida]), findFirst: jest.fn(),
    },
  };
  const prisma = { ...tx, $transaction: jest.fn((callback) => callback(tx)) };
  const vinculos = { exigirAcompanhamentoDoPersonal: jest.fn() };
  const piloto = { podeAtender: jest.fn().mockResolvedValue(true) };
  const service = new ChatAcompanhamentoService(
    prisma as unknown as PrismaService, vinculos as unknown as VinculoAcompanhamentoPolicy, piloto as unknown as PilotoProfissionalService,
  );
  return { tx, vinculos, piloto, controller: new ChatAcompanhamentoController(service) };
}

describe('Chat de acompanhamento', () => {
  it('retorna a mensagem da tentativa no escopo da conversa e do autor', async () => {
    const { controller, tx, vinculos } = simularChat();
    await expect(controller.enviar({ id: 'aluno' }, 'aluno', 'vinculo', dados)).resolves.toEqual(registro);
    expect(vinculos.exigirAcompanhamentoDoPersonal).not.toHaveBeenCalled();
    const tentativa = { vinculoId: 'vinculo', autor: 'aluno', tentativaId: dados.tentativaId.toLowerCase() };
    expect(tx.mensagemAcompanhamento.createMany).toHaveBeenCalledWith({ skipDuplicates: true, data: { ...tentativa, texto: dados.texto } });
    expect(tx.mensagemAcompanhamento.findUniqueOrThrow).toHaveBeenCalledWith({ where: { vinculoId_autor_tentativaId: tentativa } });
    expect(tx.conversaAcompanhamento.createMany).not.toHaveBeenCalled();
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
});
