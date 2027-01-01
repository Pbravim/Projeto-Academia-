import { PecasDivulgacaoService } from '../pecas-divulgacao/pecas-divulgacao.service';
import { PropostasPlanoService } from '../prescricoes/propostas-plano.service';
import type { PrismaService } from '../prisma/prisma.service';
import { CompartilhamentoSessoesService } from '../vinculos-acompanhamento/compartilhamento-sessoes.service';
import type { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { AcompanhamentoSomenteLeituraException, exigirAcompanhamentoAtivoParaAluno } from './acompanhamento-somente-leitura';
import { PRAZO_TOLERANCIA_DIAS } from './oferta-assinatura-profissional';

const DIA = 24 * 60 * 60 * 1_000;
const agora = new Date('2026-12-28T12:00:00.000Z');

interface Situacao {
  /** O vínculo tem linha em `vinculos_em_consulta` (redução de capacidade). */
  emConsulta?: boolean;
  /** Há quantos ms a vigência da assinatura do personal terminou; ausente = personal sem assinatura. */
  vencidaHa?: number;
}

/** Banco falso que responde pela tabela consultada, como os specs da assinatura: o relógio vem na própria linha. */
function banco({ emConsulta = false, vencidaHa }: Situacao = {}) {
  const $queryRaw = jest.fn(async (partes: TemplateStringsArray) => {
    const sql = partes.join('?');
    if (sql.includes('FROM vinculos_em_consulta')) return emConsulta ? [{ emConsulta: true }] : [];
    if (sql.includes('assinaturas_profissionais')) {
      if (vencidaHa === undefined) return [];
      const vigenciaFim = new Date(agora.getTime() - vencidaHa);
      return [{ vigenciaInicio: new Date(vigenciaFim.getTime() - 30 * DIA), vigenciaFim, agora }];
    }
    // Transição do piloto (só é consultada com data de lançamento no ambiente): personal fora do piloto.
    if (sql.includes('liberacoes_piloto_profissional')) return [{ agora, participante: false }];
    // Demais leituras das operações: a peça, o vínculo ativo do aluno e as travas.
    return [{ id: 'v-1', vinculoId: 'v-1', personalId: 'personal-1' }];
  });
  return {
    $queryRaw,
    propostaPlanoSemanal: { findUniqueOrThrow: jest.fn(), findFirstOrThrow: jest.fn() },
    compartilhamentoSessoes: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
    canalPecaDivulgacao: { findMany: jest.fn(), update: jest.fn() },
  };
}

const consultas = (tx: ReturnType<typeof banco>) => tx.$queryRaw.mock.calls.map(([partes]) => partes.join('?'));
const prismaDe = (tx: ReturnType<typeof banco>) => ({ $transaction: (fn: (cliente: unknown) => unknown) => fn(tx) }) as unknown as PrismaService;
const politica = {} as VinculoAcompanhamentoPolicy;
/** O gate só usa `$queryRaw`; o falso não reproduz o tipo de retorno do Prisma. */
const exigir = (tx: ReturnType<typeof banco>) =>
  exigirAcompanhamentoAtivoParaAluno(tx as unknown as Parameters<typeof exigirAcompanhamentoAtivoParaAluno>[0], 'v-1');

describe('exigirAcompanhamentoAtivoParaAluno', () => {
  it('recusa com o código neutro quando o vínculo está em consulta pela redução, sem ler a assinatura', async () => {
    const tx = banco({ emConsulta: true });

    const erro = await exigir(tx).catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(AcompanhamentoSomenteLeituraException);
    const resposta = (erro as AcompanhamentoSomenteLeituraException).getResponse();
    expect(resposta).toEqual({ statusCode: 403, code: 'ACOMPANHAMENTO_SOMENTE_LEITURA', message: expect.any(String) });
    // O motivo é da conta do personal: o texto entregue ao aluno não o revela.
    expect(JSON.stringify(resposta)).not.toMatch(/consulta|limite|redu|capacidade|vaga|assinatura|renov|venc|piloto|contrat/i);
    expect(consultas(tx)).toHaveLength(1);
  });

  it('recusa quando a assinatura do personal venceu além da tolerância', async () => {
    const tx = banco({ vencidaHa: PRAZO_TOLERANCIA_DIAS * DIA + 1_000 });
    await expect(exigir(tx)).rejects.toBeInstanceOf(AcompanhamentoSomenteLeituraException);
  });

  it.each([
    ['personal sem assinatura', {}],
    ['assinatura vigente', { vencidaHa: -DIA }],
    ['assinatura vencida ainda dentro da tolerância', { vencidaHa: PRAZO_TOLERANCIA_DIAS * DIA - 1_000 }],
  ] as [string, Situacao][])('deixa passar: %s', async (_caso, situacao) => {
    await expect(exigir(banco(situacao))).resolves.toBeUndefined();
  });
});

describe('ações do aluno que geram conteúdo novo para o personal, com o vínculo em Modo de consulta', () => {
  it('aplicar dia de proposta é recusado antes de ler a proposta', async () => {
    const tx = banco({ emConsulta: true });
    const service = new PropostasPlanoService(prismaDe(tx), politica);

    await expect(service.aplicarDia('aluno-1', 'proposta-1', 'seg')).rejects.toBeInstanceOf(AcompanhamentoSomenteLeituraException);
    expect(tx.propostaPlanoSemanal.findUniqueOrThrow).not.toHaveBeenCalled();
  });

  it('compartilhar sessões é recusado sem gravar a concessão', async () => {
    const tx = banco({ emConsulta: true });
    const service = new CompartilhamentoSessoesService(prismaDe(tx), politica);

    await expect(service.conceder('aluno-1', 'v-1', { inicio: '2026-12-01', fim: '2026-12-05', fuso: 'UTC' }))
      .rejects.toBeInstanceOf(AcompanhamentoSomenteLeituraException);
    expect(tx.compartilhamentoSessoes.findUnique).not.toHaveBeenCalled();
    expect(tx.compartilhamentoSessoes.create).not.toHaveBeenCalled();
  });

  it('aprovar canal de peça é recusado sem gravar o aceite', async () => {
    const tx = banco({ vencidaHa: PRAZO_TOLERANCIA_DIAS * DIA + 1_000 });
    const service = new PecasDivulgacaoService(prismaDe(tx), politica);

    await expect(service.aprovar('aluno-1', 'peca-1', { canais: ['Instagram'] })).rejects.toBeInstanceOf(AcompanhamentoSomenteLeituraException);
    expect(tx.canalPecaDivulgacao.findMany).not.toHaveBeenCalled();
    expect(tx.canalPecaDivulgacao.update).not.toHaveBeenCalled();
  });

  it('o vínculo é conferido (ativo e do aluno) antes do gate: vínculo inexistente segue respondendo 404', async () => {
    const tx = banco({ emConsulta: true });
    tx.$queryRaw.mockResolvedValueOnce([]);
    const service = new PropostasPlanoService(prismaDe(tx), politica);

    await expect(service.aplicarDia('aluno-1', 'proposta-1', 'seg')).rejects.toMatchObject({ status: 404 });
    expect(consultas(tx)).toHaveLength(1);
  });
});
