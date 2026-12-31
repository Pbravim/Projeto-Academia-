import type { PrismaService } from '../prisma/prisma.service';

import { CompartilhamentoSessoesService } from './compartilhamento-sessoes.service';
import type { VinculoAcompanhamentoPolicy } from './vinculo-acompanhamento.policy';

const periodoId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const sessaoId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const cursor = (valor: unknown) => Buffer.from(JSON.stringify(valor)).toString('base64url');
const ler = (texto: string) => JSON.parse(Buffer.from(texto, 'base64url').toString());
const concessao = {
  id: periodoId, vinculoId: 'v-1', inicio: new Date('2026-12-01T00:00:00.000Z'), fim: new Date('2026-12-05T00:00:00.000Z'),
  fuso: 'America/Sao_Paulo', inicioUtc: new Date('2026-12-01T03:00:00.000Z'), fimUtc: new Date('2026-12-06T03:00:00.000Z'), revogadoEm: null,
};
const sessao = (id: string) => ({
  id, concluidaEm: new Date('2026-12-02T12:00:00.000Z'),
  ficha: { nome: 'Ficha A', prescricao: { vinculoId: 'v-1', vinculo: { alunoId: 'aluno-1' } }, exercicios: [] }, registros: [],
});

function montar() {
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([{ id: 'v-1' }]),
    compartilhamentoSessoes: { findUnique: jest.fn().mockResolvedValue(concessao) },
    retornoSessoes: { findUnique: jest.fn().mockResolvedValue(null) },
    sessaoPrescrita: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn() },
  };
  const prisma = { $transaction: jest.fn((fn: (cliente: unknown) => unknown) => fn(tx)) };
  const politica = { exigirAcompanhamentoDoPersonal: jest.fn().mockResolvedValue({ alunoId: 'aluno-1' }) };
  return { tx, service: new CompartilhamentoSessoesService(prisma as unknown as PrismaService, politica as unknown as VinculoAcompanhamentoPolicy) };
}

describe('Sessões compartilhadas — ordem', () => {
  it('sem pedir ordem, continua da mais antiga para a mais nova, com o cursor de sempre', async () => {
    const { tx, service } = montar();
    tx.sessaoPrescrita.findMany.mockResolvedValue(Array.from({ length: 21 }, (_, i) => sessao(`s-${i}`)));
    const pagina = await service.listar('personal-1', 'v-1');
    expect(tx.sessaoPrescrita.findMany.mock.calls[0][0].orderBy).toEqual([{ concluidaEm: 'asc' }, { id: 'asc' }]);
    expect(ler(pagina.proximoCursor!)).toEqual({ escopo: `${periodoId}.-`, sessaoId: 's-19' });
  });

  it('recentes: lê da mais nova para a mais antiga e o cursor guarda a ordem', async () => {
    const { tx, service } = montar();
    tx.sessaoPrescrita.findMany.mockResolvedValue(Array.from({ length: 21 }, (_, i) => sessao(`s-${i}`)));
    const pagina = await service.listar('personal-1', 'v-1', undefined, 'recentes');
    expect(tx.sessaoPrescrita.findMany.mock.calls[0][0].orderBy).toEqual([{ concluidaEm: 'desc' }, { id: 'desc' }]);
    expect(pagina.sessoes).toHaveLength(20);
    expect(ler(pagina.proximoCursor!)).toEqual({ escopo: `${periodoId}.-`, sessaoId: 's-19', ordem: 'recentes' });
  });

  it('recentes: a página seguinte traz o que é mais antigo que o marcador', async () => {
    const { tx, service } = montar();
    const marcador = { id: sessaoId, concluidaEm: new Date('2026-12-02T12:00:00.000Z') };
    tx.sessaoPrescrita.findFirst.mockResolvedValue(marcador);
    await service.listar('personal-1', 'v-1', cursor({ escopo: `${periodoId}.-`, sessaoId, ordem: 'recentes' }), 'recentes');
    expect(tx.sessaoPrescrita.findMany.mock.calls[0][0].where.AND[1]).toEqual({ OR: [
      { concluidaEm: { lt: marcador.concluidaEm } },
      { concluidaEm: marcador.concluidaEm, id: { lt: marcador.id } },
    ] });
  });

  it('cursor de uma ordem não continua a leitura na outra, e ordem desconhecida no cursor é recusada', async () => {
    const { tx, service } = montar();
    tx.sessaoPrescrita.findFirst.mockResolvedValue({ id: sessaoId, concluidaEm: new Date() });
    const antigas = cursor({ escopo: `${periodoId}.-`, sessaoId });
    const recentes = cursor({ escopo: `${periodoId}.-`, sessaoId, ordem: 'recentes' });
    await expect(service.listar('personal-1', 'v-1', antigas, 'recentes')).rejects.toThrow('Cursor inválido');
    await expect(service.listar('personal-1', 'v-1', recentes)).rejects.toThrow('Cursor inválido');
    await expect(service.listar('personal-1', 'v-1', cursor({ escopo: `${periodoId}.-`, sessaoId, ordem: 'x' }), 'recentes')).rejects.toThrow('Cursor inválido');
    expect(tx.sessaoPrescrita.findMany).not.toHaveBeenCalled();
  });
});
