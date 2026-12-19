import { PRAZO_TOLERANCIA_DIAS } from '../assinatura-profissional/oferta-assinatura-profissional';
import { lancamentoPublicoDoAmbiente, VARIAVEL_LANCAMENTO_PUBLICO } from '../assinatura-profissional/transicao-piloto';
import type { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { ChatAcompanhamentoService } from './chat-acompanhamento.service';

const DIA = 24 * 60 * 60 * 1_000;
const lancamento = new Date('2027-05-03T12:00:00.000Z');
const apos = (dias: number, ms = 0) => new Date(lancamento.getTime() + dias * DIA + ms);
const vencida = { vigenciaInicio: apos(-60), vigenciaFim: apos(-30) };
const persistida = { id: 'mensagem', autor: 'aluno', texto: 'Bom dia', enviadaEm: apos(-1), removidaEm: null } as const;

interface Cenario { agora: Date; assinatura?: typeof vencida; participante?: boolean; personalPodeAtender?: boolean }

/** Banco falso por tabela: a assinatura (ou não), a participação no piloto e o vínculo, com o relógio do BANCO. */
function montar({ agora, assinatura, participante = true, personalPodeAtender = false }: Cenario) {
  const tx = {
    $queryRaw: jest.fn((partes: TemplateStringsArray) => {
      const sql = partes.join('?');
      if (sql.includes('liberacoes_piloto_profissional')) return Promise.resolve([{ participante, agora }]);
      if (sql.includes('assinaturas_profissionais')) return Promise.resolve(assinatura ? [{ ...assinatura, agora }] : []);
      return Promise.resolve([{ encerradoEm: null }]);
    }),
    vinculoAcompanhamento: { findFirst: jest.fn().mockResolvedValue({ personalId: 'personal' }) },
    conversaAcompanhamento: { findUnique: jest.fn().mockResolvedValue({ vinculoId: 'vinculo' }) },
    mensagemAcompanhamento: { findMany: jest.fn().mockResolvedValue([persistida]) },
  };
  const prisma = { ...tx, $transaction: jest.fn((callback: (t: typeof tx) => unknown) => callback(tx)) };
  const vinculos = { exigirAcompanhamentoDoPersonal: jest.fn().mockResolvedValue({ alunoId: 'aluno', personalId: 'personal' }) };
  const piloto = { podeAtender: jest.fn().mockResolvedValue(personalPodeAtender) };
  return new ChatAcompanhamentoService(
    prisma as unknown as PrismaService, vinculos as unknown as VinculoAcompanhamentoPolicy, piloto as unknown as PilotoProfissionalService,
  );
}

describe('motivo da conversa só para leitura na transição do piloto', () => {
  const anterior = process.env[VARIAVEL_LANCAMENTO_PUBLICO];
  beforeEach(() => { process.env[VARIAVEL_LANCAMENTO_PUBLICO] = lancamento.toISOString(); });
  afterAll(() => {
    if (anterior === undefined) delete process.env[VARIAVEL_LANCAMENTO_PUBLICO];
    else process.env[VARIAVEL_LANCAMENTO_PUBLICO] = anterior;
  });

  it('depois do prazo, o personal do piloto recebe o motivo da transição, não o da assinatura vencida', async () => {
    const pagina = await montar({ agora: apos(PRAZO_TOLERANCIA_DIAS) }).consultar('personal', 'personal', 'vinculo');
    expect(pagina).toMatchObject({ estado: 'ativo', podeEnviar: false, motivoSomenteLeitura: 'TRANSICAO_PILOTO_EM_CONSULTA', mensagens: [{ id: 'mensagem' }] });
  });

  it('o aluno desse personal recebe só o motivo neutro, sem nada do piloto ou da assinatura', async () => {
    const pagina = await montar({ agora: apos(PRAZO_TOLERANCIA_DIAS) }).consultar('aluno', 'aluno', 'vinculo');
    expect(pagina).toMatchObject({ estado: 'ativo', podeEnviar: false, motivoSomenteLeitura: 'CONVERSA_SOMENTE_LEITURA' });
    expect(JSON.stringify(pagina)).not.toMatch(/piloto|transi|assinatura|contrat/i);
  });

  it('o personal com assinatura vencida mantém o motivo da assinatura', async () => {
    const pagina = await montar({ agora: apos(1), assinatura: vencida }).consultar('personal', 'personal', 'vinculo');
    expect(pagina).toMatchObject({ podeEnviar: false, motivoSomenteLeitura: 'ASSINATURA_EM_CONSULTA' });
  });

  it('durante a transição, sem habilitação para atender, a conversa não traz motivo de assinatura', async () => {
    const pagina = await montar({ agora: apos(PRAZO_TOLERANCIA_DIAS, -1) }).consultar('personal', 'personal', 'vinculo');
    expect(pagina).toMatchObject({ podeEnviar: false });
    expect(pagina).not.toHaveProperty('motivoSomenteLeitura');
  });

  it('sem data de lançamento, o participante do piloto não recebe motivo algum', async () => {
    delete process.env[VARIAVEL_LANCAMENTO_PUBLICO];
    const pagina = await montar({ agora: apos(400) }).consultar('personal', 'personal', 'vinculo');
    expect(pagina).not.toHaveProperty('motivoSomenteLeitura');
  });
});

describe('data do lançamento público: só o que existe no calendário', () => {
  it.each([
    '2027-02-30T12:00Z', '2027-02-29T12:00:00Z', '2027-04-31T09:00:00-03:00', '2027-00-10T12:00Z', '2027-13-01T12:00Z',
    '2027-05-00T12:00Z', '2027-05-32T12:00Z', '2027-05-03T24:00Z', '2027-05-03T25:00:00Z', '2027-05-03T12:60Z', '2027-05-03T12:00:60Z',
  ])('recusa "%s" em vez de rolar para outro dia em silêncio', (valor) => {
    expect(() => lancamentoPublicoDoAmbiente(valor)).toThrow(VARIAVEL_LANCAMENTO_PUBLICO);
  });

  it('aceita o dia 29 de fevereiro de ano bissexto e os últimos instantes válidos', () => {
    expect(lancamentoPublicoDoAmbiente('2028-02-29T12:00Z')).toEqual(new Date('2028-02-29T12:00:00.000Z'));
    expect(lancamentoPublicoDoAmbiente('2027-12-31T23:59:59.999-03:00')).toEqual(new Date('2028-01-01T02:59:59.999Z'));
    expect(lancamentoPublicoDoAmbiente('2027-01-31T00:00+14:00')).toEqual(new Date('2027-01-30T10:00:00.000Z'));
  });
});
