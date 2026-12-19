import { ForbiddenException } from '@nestjs/common';

import type { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { ChatAcompanhamentoService } from './chat-acompanhamento.service';

const dados = { tentativaId: 'ea71e13d-339f-4959-aae4-e482f4ab0f66', texto: 'Bom dia' };
const persistida = { id: 'mensagem', autor: 'aluno', texto: dados.texto, enviadaEm: new Date('2027-03-02T14:00:00Z'), removidaEm: null } as const;

/** Chat sobre um vínculo que está (ou não) em Modo de consulta pela redução de capacidade; a assinatura do personal está em dia. */
function montar({ emConsulta = true } = {}) {
  const tx = {
    $queryRaw: jest.fn((partes: TemplateStringsArray) => {
      const sql = partes.join('?');
      if (sql.includes('vinculos_em_consulta')) return Promise.resolve(emConsulta ? [{ emConsulta: true }] : []);
      return Promise.resolve(sql.includes('assinaturas_profissionais') ? [] : [{ encerradoEm: null }]);
    }),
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
  const piloto = { podeAtender: jest.fn().mockResolvedValue(true) };
  const service = new ChatAcompanhamentoService(
    prisma as unknown as PrismaService, vinculos as unknown as VinculoAcompanhamentoPolicy, piloto as unknown as PilotoProfissionalService,
  );
  return { service, tx };
}

const sqlExecutado = (tx: ReturnType<typeof montar>['tx']) => tx.$queryRaw.mock.calls.map(([partes]) => (partes as unknown as string[]).join('?'));

describe('Chat de um vínculo em Modo de consulta pela redução de capacidade', () => {
  it('o aluno lê a conversa e não envia, com motivo e erro NEUTROS (nada sobre limite, redução ou assinatura)', async () => {
    const { service, tx } = montar();
    const pagina = await service.consultar('aluno', 'aluno', 'vinculo');
    expect(pagina).toMatchObject({ estado: 'ativo', podeEnviar: false, motivoSomenteLeitura: 'CONVERSA_SOMENTE_LEITURA', mensagens: [{ id: 'mensagem' }] });
    expect(pagina).not.toHaveProperty('vinculoEmConsulta');

    const erro = await service.enviar('aluno', 'aluno', 'vinculo', dados).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ForbiddenException);
    const corpo = (erro as ForbiddenException).getResponse();
    expect(corpo).toEqual({ statusCode: 403, code: 'CONVERSA_SOMENTE_LEITURA', message: 'A conversa está disponível somente para leitura.' });
    expect(JSON.stringify([pagina, corpo])).not.toMatch(/assinatura|renov|venc|limite|redu|capacidade|vaga/i);
    expect(tx.mensagemAcompanhamento.createMany).not.toHaveBeenCalled();
    expect(tx.pushEvento.create).not.toHaveBeenCalled();
  });

  it('o aluno não remove a própria mensagem: recusa neutra antes de tocar na mensagem', async () => {
    const { service, tx } = montar();
    const erro = await service.remover('aluno', 'aluno', 'vinculo', 'mensagem').catch((e: unknown) => e);
    expect((erro as ForbiddenException).getResponse()).toMatchObject({ statusCode: 403, code: 'CONVERSA_SOMENTE_LEITURA' });
    expect(sqlExecutado(tx).some((sql) => sql.includes('mensagens_acompanhamento'))).toBe(false);
  });

  it('o personal lê a conversa e fica sabendo que o vínculo está em consulta', async () => {
    const { service } = montar();
    const pagina = await service.consultar('personal', 'personal', 'vinculo');
    expect(pagina).toMatchObject({ estado: 'ativo', podeEnviar: false, vinculoEmConsulta: true, mensagens: [{ id: 'mensagem' }] });
    expect(pagina).not.toHaveProperty('motivoSomenteLeitura');
  });

  it('fora da consulta, as duas partes seguem enviando e a página não traz motivo', async () => {
    const { service, tx } = montar({ emConsulta: false });
    for (const papel of ['personal', 'aluno'] as const) {
      const pagina = await service.consultar(papel, papel, 'vinculo');
      expect(pagina).toMatchObject({ estado: 'ativo', podeEnviar: true });
      expect(pagina).not.toHaveProperty('vinculoEmConsulta');
      expect(pagina).not.toHaveProperty('motivoSomenteLeitura');
    }
    await expect(service.enviar('aluno', 'aluno', 'vinculo', dados)).resolves.toMatchObject({ id: 'mensagem' });
    // A remoção passa do gate e chega à busca da mensagem (o fake responde com uma linha sem `enviadaEm`).
    await service.remover('aluno', 'aluno', 'vinculo', 'mensagem').catch(() => undefined);
    expect(sqlExecutado(tx).some((sql) => sql.includes('FROM mensagens_acompanhamento'))).toBe(true);
  });
});
