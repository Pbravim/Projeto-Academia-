import { AcompanhamentoSomenteLeituraException } from '../assinatura-profissional/acompanhamento-somente-leitura';
import { PRAZO_TOLERANCIA_DIAS } from '../assinatura-profissional/oferta-assinatura-profissional';
import type { PrismaService } from '../prisma/prisma.service';

import { CompartilhamentoItensService } from './compartilhamento-itens.service';
import type { VinculoAcompanhamentoPolicy } from './vinculo-acompanhamento.policy';

const DIA = 24 * 60 * 60 * 1_000;
const agora = new Date('2026-12-28T12:00:00.000Z');

interface Situacao {
  emConsulta?: boolean;
  /** Há quantos ms a vigência da assinatura do personal terminou; ausente = personal sem assinatura. */
  vencidaHa?: number;
  /** O vínculo não é deste aluno ou já foi encerrado. */
  semVinculo?: boolean;
  participouDoPiloto?: boolean;
}

/** Banco falso que responde pela tabela consultada; o relógio vem na própria linha. */
function montar({ emConsulta = false, vencidaHa, semVinculo = false, participouDoPiloto = false }: Situacao = {}) {
  const concessao = () => ({ findUnique: jest.fn(async () => null), create: jest.fn(), update: jest.fn(), updateMany: jest.fn() });
  const tx = {
    $queryRaw: jest.fn(async (partes: TemplateStringsArray) => {
      const sql = partes.join('?');
      if (sql.includes('FROM vinculos_em_consulta')) return emConsulta ? [{ emConsulta: true }] : [];
      if (sql.includes('assinaturas_profissionais')) {
        if (vencidaHa === undefined) return [];
        const vigenciaFim = new Date(agora.getTime() - vencidaHa);
        return [{ vigenciaInicio: new Date(vigenciaFim.getTime() - 30 * DIA), vigenciaFim, agora }];
      }
      if (sql.includes('liberacoes_piloto_profissional')) return [{ agora, participante: participouDoPiloto }];
      return semVinculo ? [] : [{ id: 'v-1' }];
    }),
    fotoAvaliacao: { findFirst: jest.fn(async () => ({ avaliacaoId: 'a-1', avaliacao: { vinculoId: 'v-1' } })) },
    avaliacao: { findFirst: jest.fn(async () => ({ vinculoId: 'v-1', revisaoAtual: 2 })) },
    compartilhamentoFoto: concessao(),
    compartilhamentoAvaliacao: concessao(),
  };
  const prisma = { $transaction: (operacao: (cliente: unknown) => unknown) => operacao(tx) } as unknown as PrismaService;
  const servico = new CompartilhamentoItensService(prisma, {} as VinculoAcompanhamentoPolicy);
  const consultas = () => tx.$queryRaw.mock.calls.map(([partes]) => partes.join('?'));
  return { tx, servico, consultas };
}

type Montado = ReturnType<typeof montar>;
const conceder = {
  foto: ({ servico }: Montado) => servico.conceder('aluno-1', 'v-1', 'foto', 'f-1'),
  avaliacao: ({ servico }: Montado) => servico.conceder('aluno-1', 'v-1', 'avaliacao', 'a-1', 2),
};
const tipos = ['foto', 'avaliacao'] as const;

function nadaFoiGravado({ tx }: Montado) {
  for (const tabela of [tx.compartilhamentoFoto, tx.compartilhamentoAvaliacao]) {
    expect(tabela.create).not.toHaveBeenCalled();
    expect(tabela.update).not.toHaveBeenCalled();
  }
}

describe('compartilhamento por item com o acompanhamento só para leitura (#294)', () => {
  const lancamento = process.env.LANCAMENTO_PUBLICO_EM;
  beforeEach(() => { delete process.env.LANCAMENTO_PUBLICO_EM; });
  afterAll(() => {
    if (lancamento === undefined) delete process.env.LANCAMENTO_PUBLICO_EM;
    else process.env.LANCAMENTO_PUBLICO_EM = lancamento;
  });

  const bloqueios: [string, Situacao][] = [
    ['vínculo em consulta pela redução', { emConsulta: true }],
    ['assinatura do personal vencida além da tolerância', { vencidaHa: PRAZO_TOLERANCIA_DIAS * DIA + 1_000 }],
  ];

  describe.each(tipos)('%s', (tipo) => {
    it.each(bloqueios)('recusa conceder com o código neutro e não grava: %s', async (_caso, situacao) => {
      const montado = montar(situacao);

      const erro = await conceder[tipo](montado).catch((e: unknown) => e);

      expect(erro).toBeInstanceOf(AcompanhamentoSomenteLeituraException);
      const resposta = (erro as AcompanhamentoSomenteLeituraException).getResponse();
      expect(resposta).toEqual({ statusCode: 403, code: 'ACOMPANHAMENTO_SOMENTE_LEITURA', message: expect.any(String) });
      expect(JSON.stringify(resposta)).not.toMatch(/consulta|limite|redu|capacidade|vaga|assinatura|renov|venc|piloto|contrat/i);
      nadaFoiGravado(montado);
      // A situação é lida depois de travar o vínculo, na mesma transação.
      expect(montado.consultas()[0]).toContain('FOR NO KEY UPDATE');
    });

    it('recusa conceder quando a transição do piloto do personal terminou', async () => {
      process.env.LANCAMENTO_PUBLICO_EM = new Date(agora.getTime() - 365 * DIA).toISOString();
      const montado = montar({ participouDoPiloto: true });
      await expect(conceder[tipo](montado)).rejects.toBeInstanceOf(AcompanhamentoSomenteLeituraException);
      nadaFoiGravado(montado);
    });

    it('conta alheia ou vínculo encerrado segue respondendo 404, sem ler a situação do personal', async () => {
      const montado = montar({ emConsulta: true, semVinculo: true });
      await expect(conceder[tipo](montado)).rejects.toMatchObject({ status: 404 });
      expect(montado.consultas()).toHaveLength(1);
      nadaFoiGravado(montado);
    });

    it.each(bloqueios)('revogar segue liberado: %s', async (_caso, situacao) => {
      const { servico, tx } = montar(situacao);
      const id = tipo === 'foto' ? 'f-1' : 'a-1';
      await expect(servico.revogar('aluno-1', 'v-1', tipo, id)).resolves.toEqual({ tipo, id, compartilhado: false, revisao: null });
      expect((tipo === 'foto' ? tx.compartilhamentoFoto : tx.compartilhamentoAvaliacao).updateMany).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['personal sem assinatura', {}],
      ['assinatura vigente', { vencidaHa: -DIA }],
      ['assinatura vencida dentro da tolerância', { vencidaHa: PRAZO_TOLERANCIA_DIAS * DIA - 1_000 }],
    ] as [string, Situacao][])('vínculo normal continua concedendo: %s', async (_caso, situacao) => {
      const montado = montar(situacao);
      await expect(conceder[tipo](montado)).resolves.toMatchObject({ tipo, compartilhado: true });
      expect((tipo === 'foto' ? montado.tx.compartilhamentoFoto : montado.tx.compartilhamentoAvaliacao).create).toHaveBeenCalledTimes(1);
    });
  });
});
