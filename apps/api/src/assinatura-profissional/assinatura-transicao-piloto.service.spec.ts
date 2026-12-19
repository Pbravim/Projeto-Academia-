import type { FilaConviteAcompanhamentoService } from '../convites-acompanhamento/fila-convite-acompanhamento.service';
import type { PrismaService } from '../prisma/prisma.service';

import { AssinaturaProfissionalModule } from './assinatura-profissional.module';
import { AssinaturaProfissionalService } from './assinatura-profissional.service';
import { OFERTA_ASSINATURA_PROFISSIONAL, PRAZO_TOLERANCIA_DIAS } from './oferta-assinatura-profissional';
import { ProvedorCobrancaEmMemoria } from './provedor-cobranca-em-memoria';
import { VARIAVEL_LANCAMENTO_PUBLICO } from './transicao-piloto';

const DIA = 24 * 60 * 60 * 1_000;
const lancamento = new Date('2027-05-03T12:00:00.000Z');
const apos = (dias: number, ms = 0) => new Date(lancamento.getTime() + dias * DIA + ms);
const limite = apos(PRAZO_TOLERANCIA_DIAS).toISOString();
const personal = 'personal-1';

interface Assinatura { vigenciaInicio: Date | null; vigenciaFim: Date | null; canceladaEm: Date | null }

/** Prisma falso da consulta: a assinatura gravada (ou não) e a participação no piloto. */
function montar({ assinatura = null as Assinatura | null, participante = true } = {}) {
  const $queryRaw = jest.fn((partes: TemplateStringsArray) => {
    if (!partes.join('?').includes('liberacoes_piloto_profissional')) throw new Error('consulta inesperada');
    // O relógio do banco é propositalmente outro: a consulta usa o instante que recebeu.
    return Promise.resolve([{ participante, agora: apos(4_000) }]);
  });
  const prisma = {
    $queryRaw,
    assinaturaProfissional: { findUnique: jest.fn(() => Promise.resolve(assinatura)) },
    cadastroProfissional: { findUnique: jest.fn(() => Promise.resolve({ limiteAlunosAtivos: 4 })) },
    vinculoAcompanhamento: { count: jest.fn(() => Promise.resolve(3)) },
  };
  const service = new AssinaturaProfissionalService(
    prisma as unknown as PrismaService, {} as FilaConviteAcompanhamentoService, new ProvedorCobrancaEmMemoria(),
  );
  return { service, $queryRaw };
}

const semAssinatura = {
  estado: 'sem-assinatura', vigenciaInicio: null, vigenciaFim: null,
  limiteAlunosAtivos: 4, vinculosAtivos: 3, oferta: OFERTA_ASSINATURA_PROFISSIONAL,
};

describe('consulta da assinatura na transição do piloto', () => {
  const anterior = process.env[VARIAVEL_LANCAMENTO_PUBLICO];
  const restaurar = () => {
    if (anterior === undefined) delete process.env[VARIAVEL_LANCAMENTO_PUBLICO];
    else process.env[VARIAVEL_LANCAMENTO_PUBLICO] = anterior;
  };
  beforeEach(() => { process.env[VARIAVEL_LANCAMENTO_PUBLICO] = lancamento.toISOString(); });
  afterAll(restaurar);

  it('sem data de lançamento configurada, o participante do piloto segue como hoje', async () => {
    delete process.env[VARIAVEL_LANCAMENTO_PUBLICO];
    const { service, $queryRaw } = montar();
    await expect(service.consultar(personal, apos(400))).resolves.toEqual(semAssinatura);
    expect($queryRaw).not.toHaveBeenCalled();
  });

  it('antes do lançamento nada é avisado', async () => {
    await expect(montar().service.consultar(personal, apos(0, -1))).resolves.toEqual(semAssinatura);
  });

  it('do lançamento ao fim do sétimo dia avisa a transição com a data-limite', async () => {
    for (const agora of [apos(0), apos(PRAZO_TOLERANCIA_DIAS, -1)]) {
      await expect(montar().service.consultar(personal, agora)).resolves.toEqual({
        ...semAssinatura, acesso: 'em-tolerancia', toleranciaFim: limite, transicaoPiloto: true,
      });
    }
  });

  it('depois do prazo informa o modo de consulta, mantendo a data-limite', async () => {
    await expect(montar().service.consultar(personal, apos(PRAZO_TOLERANCIA_DIAS))).resolves.toEqual({
      ...semAssinatura, acesso: 'em-consulta', toleranciaFim: limite, transicaoPiloto: true,
    });
  });

  it('quem não participa do piloto não recebe aviso de transição', async () => {
    await expect(montar({ participante: false }).service.consultar(personal, apos(30))).resolves.toEqual(semAssinatura);
  });

  it('quem contratou responde pela própria assinatura, sem marca de transição', async () => {
    const assinatura = { vigenciaInicio: apos(8), vigenciaFim: apos(38), canceladaEm: null };
    const { service, $queryRaw } = montar({ assinatura });
    const consulta = await service.consultar(personal, apos(9));
    expect(consulta).toMatchObject({ estado: 'ativa', acesso: 'vigente', toleranciaFim: apos(38 + PRAZO_TOLERANCIA_DIAS).toISOString() });
    expect(consulta).not.toHaveProperty('transicaoPiloto');
    expect($queryRaw).not.toHaveBeenCalled();
  });

  it('assinatura contratada e depois vencida segue a tolerância dela, não a do lançamento', async () => {
    const assinatura = { vigenciaInicio: apos(8), vigenciaFim: apos(38), canceladaEm: null };
    const consulta = await montar({ assinatura }).service.consultar(personal, apos(40));
    expect(consulta).toMatchObject({ estado: 'expirada', acesso: 'em-tolerancia', toleranciaFim: apos(38 + PRAZO_TOLERANCIA_DIAS).toISOString() });
    expect(consulta).not.toHaveProperty('transicaoPiloto');
  });

  it('data de lançamento ilegível impede a subida do módulo', () => {
    const modulo = new AssinaturaProfissionalModule();
    expect(() => modulo.onModuleInit()).not.toThrow();
    process.env[VARIAVEL_LANCAMENTO_PUBLICO] = '2027-05-03';
    expect(() => modulo.onModuleInit()).toThrow(VARIAVEL_LANCAMENTO_PUBLICO);
    delete process.env[VARIAVEL_LANCAMENTO_PUBLICO];
    expect(() => modulo.onModuleInit()).not.toThrow();
  });
});
