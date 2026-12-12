import { createHash } from 'node:crypto';

import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';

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

function pdfInventado(total?: number): Buffer {
  const inicio = '%PDF-1.4\n%';
  const fim = '\nstartxref\n0\n%%EOF\n';
  const preenchimento = total === undefined ? 32 : total - inicio.length - fim.length;
  return Buffer.from(inicio + 'x'.repeat(preenchimento) + fim, 'latin1');
}

function hashDe(conteudo: Buffer) {
  return createHash('sha256').update(conteudo).digest('hex');
}

function simularAnexos() {
  const chat = simularChat();
  const anexos = {
    create: jest.fn().mockResolvedValue({ id: 'anexo' }),
    findUnique: jest.fn(),
    findFirst: jest.fn(),
  };
  const gravadas = new Map<number, Buffer>();
  const partes = {
    create: jest.fn(async ({ data }: { data: { ordem: number; conteudo: Buffer } }) => {
      gravadas.set(data.ordem, data.conteudo);
      return { ordem: data.ordem };
    }),
    findUnique: jest.fn(async ({ where }: { where: { anexoId_ordem: { ordem: number } } }) => {
      const conteudo = gravadas.get(where.anexoId_ordem.ordem);
      return conteudo ? { conteudo } : null;
    }),
  };
  Object.assign(chat.tx, { anexoMensagemAcompanhamento: anexos, parteAnexoMensagemAcompanhamento: partes });
  chat.tx.mensagemAcompanhamento.findUniqueOrThrow.mockResolvedValue({ ...persistida, texto: '' });
  const guardar = (conteudo: Buffer) => {
    gravadas.clear();
    for (let inicio = 0, ordem = 0; inicio < conteudo.length; inicio += 1_048_576, ordem += 1) {
      gravadas.set(ordem, conteudo.subarray(inicio, inicio + 1_048_576));
    }
  };
  return { ...chat, anexos, partes, gravadas, guardar };
}

describe('Anexos do chat de acompanhamento', () => {
  const tentativa = dados.tentativaId;
  const pdf = pdfInventado();

  it('grava mensagem e anexo juntos, com push genérico só na primeira inserção', async () => {
    const { controller, tx, anexos, partes } = simularAnexos();
    const resposta = await controller.enviarAnexo({ id: 'aluno' }, 'aluno', 'vinculo', { tentativaId: tentativa },
      { buffer: pdf, mimetype: 'application/pdf' });
    expect(resposta).toEqual({
      id: 'mensagem', autor: 'aluno', texto: 'Documento PDF', enviadaEm: enviadaEm.toISOString(), removidaEm: null,
      anexo: { tipo: 'application/pdf', tamanho: pdf.length },
    });
    expect(tx.mensagemAcompanhamento.createMany).toHaveBeenCalledWith({ skipDuplicates: true, data: {
      vinculoId: 'vinculo', autor: 'aluno', tentativaId: tentativa.toLowerCase(), texto: '',
    } });
    expect(anexos.create).toHaveBeenCalledWith({ select: { id: true }, data: {
      mensagemId: 'mensagem', tipo: 'application/pdf', tamanho: pdf.length, hash: expect.stringMatching(/^[0-9a-f]{64}$/),
    } });
    expect(partes.create.mock.calls).toEqual([[{ select: { ordem: true }, data: { anexoId: 'anexo', ordem: 0, conteudo: pdf } }]]);
    expect(tx.pushEvento.create).toHaveBeenCalledWith({ data: { mensagemId: 'mensagem', destinatarioId: 'personal' } });
  });

  it('grava o binário em partes de 1 MiB, sem copiar, e remonta na leitura', async () => {
    const { controller, anexos, partes, gravadas } = simularAnexos();
    const grande = pdfInventado(20_000_000);
    await controller.enviarAnexo({ id: 'aluno' }, 'aluno', 'vinculo', { tentativaId: tentativa }, { buffer: grande, mimetype: 'application/pdf' });
    expect(partes.create).toHaveBeenCalledTimes(20);
    expect(partes.create.mock.calls.map(([{ data }]) => data.ordem)).toEqual([...Array(20).keys()]);
    expect(partes.create.mock.calls.map(([{ data }]) => data.conteudo.length)).toEqual([...Array(19).fill(1_048_576), 20_000_000 - 19 * 1_048_576]);
    expect(gravadas.get(0)!.buffer).toBe(grande.buffer);

    const metadado = { id: 'anexo', tipo: 'application/pdf', tamanho: grande.length, hash: hashDe(grande) };
    anexos.findFirst.mockResolvedValueOnce(metadado);
    const lido = await controller.abrirAnexo({ id: 'aluno' }, 'aluno', 'vinculo', 'mensagem');
    expect(Buffer.compare(lido.getStream().read() as Buffer, grande)).toBe(0);
    expect(partes.findUnique).toHaveBeenCalledTimes(20);

    const original = gravadas.get(7)!;
    gravadas.delete(7);
    anexos.findFirst.mockResolvedValueOnce(metadado);
    await expect(controller.abrirAnexo({ id: 'aluno' }, 'aluno', 'vinculo', 'mensagem')).rejects.toBeInstanceOf(NotFoundException);

    gravadas.set(7, Buffer.alloc(10));
    anexos.findFirst.mockResolvedValueOnce(metadado);
    await expect(controller.abrirAnexo({ id: 'aluno' }, 'aluno', 'vinculo', 'mensagem')).rejects.toThrow('Anexo incompleto');

    // Mesmo tamanho, bytes trocados: a remontagem não bate com o hash gravado no envio.
    gravadas.set(7, Buffer.alloc(original.length, 0x41));
    anexos.findFirst.mockResolvedValueOnce(metadado);
    await expect(controller.abrirAnexo({ id: 'aluno' }, 'aluno', 'vinculo', 'mensagem')).rejects.toThrow('Anexo divergente');
  });

  it('devolve a mesma mensagem no reenvio idêntico e recusa troca de arquivo ou de espécie', async () => {
    const { controller, tx, anexos } = simularAnexos();
    tx.mensagemAcompanhamento.createMany.mockResolvedValue({ count: 0 });
    const hash = hashDe(pdf);
    anexos.findUnique.mockResolvedValueOnce({ tipo: 'application/pdf', tamanho: pdf.length, hash });
    await expect(controller.enviarAnexo({ id: 'aluno' }, 'aluno', 'vinculo', { tentativaId: tentativa },
      { buffer: pdf, mimetype: 'application/pdf' })).resolves.toMatchObject({ id: 'mensagem', anexo: { tipo: 'application/pdf' } });
    expect(anexos.create).not.toHaveBeenCalled();
    expect(tx.pushEvento.create).not.toHaveBeenCalled();

    anexos.findUnique.mockResolvedValueOnce({ tipo: 'application/pdf', tamanho: pdf.length, hash: '0'.repeat(64) });
    await expect(controller.enviarAnexo({ id: 'aluno' }, 'aluno', 'vinculo', { tentativaId: tentativa },
      { buffer: pdf, mimetype: 'application/pdf' })).rejects.toMatchObject({ response: { code: 'TENTATIVA_EM_CONFLITO' } });

    anexos.findUnique.mockResolvedValueOnce(null);
    await expect(controller.enviarAnexo({ id: 'aluno' }, 'aluno', 'vinculo', { tentativaId: tentativa },
      { buffer: pdf, mimetype: 'application/pdf' })).rejects.toBeInstanceOf(ConflictException);

    await expect(controller.enviar({ id: 'aluno' }, 'aluno', 'vinculo', dados)).rejects.toBeInstanceOf(ConflictException);

    tx.mensagemAcompanhamento.findUniqueOrThrow.mockResolvedValueOnce({ ...persistida, texto: '', removidaEm: enviadaEm });
    anexos.findUnique.mockClear();
    await expect(controller.enviarAnexo({ id: 'aluno' }, 'aluno', 'vinculo', { tentativaId: tentativa },
      { buffer: pdf, mimetype: 'application/pdf' })).resolves.toEqual({
      id: 'mensagem', autor: 'aluno', texto: 'Mensagem removida', enviadaEm: enviadaEm.toISOString(), removidaEm: enviadaEm.toISOString(),
    });
    expect(anexos.findUnique).not.toHaveBeenCalled();
  });

  it('valida formato e teto exato antes de abrir a transação', async () => {
    const { controller, anexos } = simularAnexos();
    const enviar = (buffer: Buffer, mimetype?: string) => controller.enviarAnexo({ id: 'aluno' }, 'aluno', 'vinculo', { tentativaId: tentativa },
      { buffer, mimetype });
    await expect(enviar(pdfInventado(20_000_000), 'application/pdf')).resolves.toMatchObject({ anexo: { tamanho: 20_000_000 } });
    anexos.create.mockClear();
    await expect(enviar(pdfInventado(20_000_001), 'application/pdf')).rejects.toBeInstanceOf(BadRequestException);
    await expect(enviar(Buffer.alloc(0), 'application/pdf')).rejects.toBeInstanceOf(BadRequestException);
    await expect(enviar(pdf, 'image/png')).rejects.toBeInstanceOf(BadRequestException);
    await expect(enviar(pdf)).rejects.toBeInstanceOf(BadRequestException);
    await expect(enviar(Buffer.from('<html>conteúdo inventado que não é PDF nem imagem</html>'), 'application/pdf'))
      .rejects.toMatchObject({ response: { code: 'ANEXO_INVALIDO' } });
    await expect(controller.enviarAnexo({ id: 'aluno' }, 'aluno', 'vinculo', { tentativaId: tentativa }))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(anexos.create).not.toHaveBeenCalled();
  });

  it('autoriza a leitura antes de tocar nos bytes e escopa por mensagem viva da conversa', async () => {
    const { controller, anexos, vinculos, partes, guardar } = simularAnexos();
    vinculos.exigirAcompanhamentoDoPersonal.mockRejectedValueOnce(new NotFoundException());
    await expect(controller.abrirAnexo({ id: 'personal' }, 'personal', 'vinculo', 'mensagem')).rejects.toBeInstanceOf(NotFoundException);
    expect(anexos.findFirst).not.toHaveBeenCalled();

    anexos.findFirst.mockResolvedValueOnce(null);
    await expect(controller.abrirAnexo({ id: 'aluno' }, 'aluno', 'vinculo', 'mensagem')).rejects.toBeInstanceOf(NotFoundException);
    expect(anexos.findFirst).toHaveBeenCalledWith({
      where: { mensagemId: 'mensagem', mensagem: { vinculoId: 'vinculo', removidaEm: null } },
      select: { id: true, tipo: true, tamanho: true, hash: true },
    });
    expect(partes.findUnique).not.toHaveBeenCalled();

    guardar(pdf);
    anexos.findFirst.mockResolvedValueOnce({ id: 'anexo', tipo: 'application/pdf', tamanho: pdf.length, hash: hashDe(pdf) });
    const arquivo = await controller.abrirAnexo({ id: 'personal' }, 'personal', 'vinculo', 'mensagem');
    expect(vinculos.exigirAcompanhamentoDoPersonal).toHaveBeenLastCalledWith(expect.anything(), 'personal', 'vinculo', 'consulta');
    expect(arquivo.getHeaders()).toEqual({ type: 'application/pdf', length: pdf.length, disposition: 'attachment; filename="anexo.pdf"' });
    expect(partes.findUnique).toHaveBeenCalledWith({ where: { anexoId_ordem: { anexoId: 'anexo', ordem: 0 } }, select: { conteudo: true } });

    guardar(Buffer.from('png'));
    anexos.findFirst.mockResolvedValueOnce({ id: 'anexo', tipo: 'image/png', tamanho: 3, hash: hashDe(Buffer.from('png')) });
    expect((await controller.abrirAnexo({ id: 'aluno' }, 'aluno', 'vinculo', 'mensagem')).getHeaders())
      .toEqual({ type: 'image/png', length: 3, disposition: 'inline' });

    anexos.findFirst.mockResolvedValueOnce({ id: 'anexo', tipo: 'text/html', tamanho: 3 });
    await expect(controller.abrirAnexo({ id: 'aluno' }, 'aluno', 'vinculo', 'mensagem')).rejects.toThrow('Tipo de anexo inválido');
  });

  it('remove o binário na mesma instrução que grava o marcador e lista só metadados', async () => {
    const { controller, tx } = simularAnexos();
    tx.$queryRaw.mockReset()
      .mockResolvedValueOnce([persistida])
      .mockResolvedValueOnce([{ vigente: true }])
      .mockResolvedValueOnce([{ ...persistida, texto: '', removidaEm: enviadaEm }]);
    await expect(controller.remover({ id: 'personal' }, 'personal', 'vinculo', 'mensagem')).resolves.not.toHaveProperty('anexo');
    const sql = (tx.$queryRaw.mock.calls[2][0] as TemplateStringsArray).join('?');
    expect(sql).toMatch(/WITH anexo_removido AS \(\s*DELETE FROM anexos_mensagem_acompanhamento WHERE mensagem_id = \?\s*\)\s*UPDATE mensagens_acompanhamento/);

    tx.$queryRaw.mockReset().mockResolvedValue([{ encerradoEm: null }]);
    tx.mensagemAcompanhamento.findMany.mockResolvedValueOnce([{ ...persistida, texto: '', anexo: { tipo: 'image/jpeg', tamanho: 10 } }]);
    await expect(controller.consultar({ id: 'aluno' }, 'aluno', 'vinculo', {})).resolves.toMatchObject({
      mensagens: [{ id: 'mensagem', texto: 'Foto', anexo: { tipo: 'image/jpeg', tamanho: 10 } }],
    });
    expect(tx.mensagemAcompanhamento.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      include: { anexo: { select: { tipo: true, tamanho: true } } },
    }));
  });
});
