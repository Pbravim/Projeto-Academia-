import type { EnviarRelatorioCiclo } from '@academia/contracts';

import { AcompanhamentoSomenteLeituraException, type SituacaoLidaDoVinculo } from '../assinatura-profissional/acompanhamento-somente-leitura';
import { PRAZO_TOLERANCIA_DIAS } from '../assinatura-profissional/oferta-assinatura-profissional';
import type { PrismaService } from '../prisma/prisma.service';
import type { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { RelatoriosCicloService } from './relatorios-ciclo.service';

const DIA = 24 * 60 * 60 * 1_000;
const agora = new Date('2026-12-28T12:00:00.000Z');
const relatorio: EnviarRelatorioCiclo = {
  planoId: '5f0c9a52-6a37-4d4e-9d0f-1c5b9f3d7a11', versao: 1, estado: 'em-andamento', inicio: '2026-12-07', fim: null, ate: '2026-12-28',
  semanasDecorridas: 4, totalSemanas: null, aderencia: { feitos: 0, previstos: 0, cumpridos: 0, percentual: null },
  semanas: [], blocos: [], totalSeries: 0, volume: [], cargas: [], medidas: [],
};

/** Situação lida na consulta que trava o vínculo, com a vigência do personal terminada há `ms`. */
const vencidaHa = (ms: number): SituacaoLidaDoVinculo => {
  const vigenciaFim = new Date(agora.getTime() - ms);
  return { emConsulta: false, vigenciaInicio: new Date(vigenciaFim.getTime() - 30 * DIA), vigenciaFim };
};
const ativo: SituacaoLidaDoVinculo = { emConsulta: false, vigenciaInicio: null, vigenciaFim: null };

/** `situacao` nula = nenhum vínculo ativo deste aluno (alheio ou encerrado). */
function montar(situacao: SituacaoLidaDoVinculo | null, { compartilhando = true } = {}) {
  const linha = compartilhando ? { vinculoId: 'v-1', concedidoEm: agora } : null;
  const tx = {
    $queryRaw: jest.fn(async (partes: TemplateStringsArray) => {
      // Transição do piloto: o personal participou dele.
      if (partes.join('?').includes('liberacoes_piloto_profissional')) return [{ agora, participante: true }];
      return situacao ? [{ id: 'v-1', agora, ...situacao }] : [];
    }),
    compartilhamentoRelatorioCiclo: { findUnique: jest.fn(async () => linha), upsert: jest.fn(), deleteMany: jest.fn() },
    planoPrescrito: { findUnique: jest.fn(async () => ({ vinculoId: 'v-1' })) },
    relatorioCiclo: { upsert: jest.fn() },
  };
  const prisma = { $transaction: (operacao: (cliente: unknown) => unknown) => operacao(tx) } as unknown as PrismaService;
  return { tx, servico: new RelatoriosCicloService(prisma, {} as VinculoAcompanhamentoPolicy) };
}

describe('relatório de ciclo com o acompanhamento só para leitura (#150)', () => {
  const lancamento = process.env.LANCAMENTO_PUBLICO_EM;
  beforeEach(() => { delete process.env.LANCAMENTO_PUBLICO_EM; });
  afterAll(() => {
    if (lancamento === undefined) delete process.env.LANCAMENTO_PUBLICO_EM;
    else process.env.LANCAMENTO_PUBLICO_EM = lancamento;
  });

  it.each([
    ['vínculo em consulta pela redução', { ...ativo, emConsulta: true }],
    ['assinatura do personal vencida além da tolerância', vencidaHa(PRAZO_TOLERANCIA_DIAS * DIA + 1_000)],
  ])('recusa o envio com o código neutro e não grava: %s', async (_caso, situacao) => {
    const { servico, tx } = montar(situacao);

    const erro = await servico.enviar('aluno-1', 'v-1', relatorio).catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(AcompanhamentoSomenteLeituraException);
    const resposta = (erro as AcompanhamentoSomenteLeituraException).getResponse();
    expect(resposta).toEqual({ statusCode: 403, code: 'ACOMPANHAMENTO_SOMENTE_LEITURA', message: expect.any(String) });
    expect(JSON.stringify(resposta)).not.toMatch(/consulta|limite|redu|capacidade|vaga|assinatura|renov|venc|piloto|contrat/i);
    expect(tx.relatorioCiclo.upsert).not.toHaveBeenCalled();
  });

  it('recusa o envio quando a transição do piloto do personal terminou', async () => {
    process.env.LANCAMENTO_PUBLICO_EM = new Date(agora.getTime() - 365 * DIA).toISOString();
    const { servico, tx } = montar(ativo);
    await expect(servico.enviar('aluno-1', 'v-1', relatorio)).rejects.toBeInstanceOf(AcompanhamentoSomenteLeituraException);
    expect(tx.relatorioCiclo.upsert).not.toHaveBeenCalled();
  });

  it.each([
    ['personal sem assinatura', ativo],
    ['assinatura vigente', vencidaHa(-DIA)],
    ['assinatura vencida dentro da tolerância', vencidaHa(PRAZO_TOLERANCIA_DIAS * DIA - 1_000)],
  ])('aceita o envio: %s', async (_caso, situacao) => {
    const { servico, tx } = montar(situacao);
    await expect(servico.enviar('aluno-1', 'v-1', relatorio)).resolves.toEqual({ atualizadoEm: expect.any(String) });
    expect(tx.relatorioCiclo.upsert).toHaveBeenCalledTimes(1);
  });

  it('vínculo alheio ou encerrado segue respondendo 404', async () => {
    await expect(montar(null).servico.enviar('aluno-1', 'v-1', relatorio)).rejects.toMatchObject({ status: 404 });
  });

  it('compartilhamento desligado num vínculo ativo segue com a recusa de antes, sem o código', async () => {
    const erro = await montar(ativo, { compartilhando: false }).servico.enviar('aluno-1', 'v-1', relatorio).catch((e: unknown) => e);
    expect(erro).toMatchObject({ status: 403 });
    expect(erro).not.toBeInstanceOf(AcompanhamentoSomenteLeituraException);
  });

  it('desligar, que apaga as cópias, continua liberado', async () => {
    const { servico, tx } = montar({ ...ativo, emConsulta: true });
    await expect(servico.alterar('aluno-1', 'v-1', false)).resolves.toBeDefined();
    expect(tx.compartilhamentoRelatorioCiclo.deleteMany).toHaveBeenCalledWith({ where: { vinculoId: 'v-1' } });
  });
});
