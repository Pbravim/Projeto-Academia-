import type { FilaConviteAcompanhamentoService } from '../convites-acompanhamento/fila-convite-acompanhamento.service';
import type { PrismaService } from '../prisma/prisma.service';

import { AssinaturaProfissionalService } from './assinatura-profissional.service';
import { PRAZO_TOLERANCIA_DIAS } from './oferta-assinatura-profissional';
import { ProvedorCobrancaEmMemoria } from './provedor-cobranca-em-memoria';

const DIA = 24 * 60 * 60 * 1_000;
const personal = 'personal-1';
const vigenciaInicio = new Date('2027-02-01T12:00:00.000Z');
const vigenciaFim = new Date('2027-03-01T12:00:00.000Z');
const apos = (dias: number, ms = 0) => new Date(vigenciaFim.getTime() + dias * DIA + ms);
const toleranciaFim = apos(PRAZO_TOLERANCIA_DIAS).toISOString();

function montar(assinatura: Record<string, unknown> | null) {
  const prisma = {
    assinaturaProfissional: { findUnique: jest.fn(() => Promise.resolve(assinatura)) },
    cadastroProfissional: { findUnique: jest.fn(() => Promise.resolve({ limiteAlunosAtivos: 10 })) },
    vinculoAcompanhamento: { count: jest.fn(() => Promise.resolve(4)) },
  };
  return new AssinaturaProfissionalService(
    prisma as unknown as PrismaService, {} as FilaConviteAcompanhamentoService, new ProvedorCobrancaEmMemoria(),
  );
}

describe('consulta da Assinatura profissional: tolerância e modo de consulta', () => {
  const comAssinatura = () => montar({ vigenciaInicio, vigenciaFim, canceladaEm: null });

  it('com vigência em curso informa acesso vigente e a data-limite da tolerância', async () => {
    await expect(comAssinatura().consultar(personal, apos(0, -1))).resolves.toMatchObject({
      estado: 'ativa', acesso: 'vigente', toleranciaFim, limiteAlunosAtivos: 10, vinculosAtivos: 4,
    });
  });

  it('do vencimento ao fim do dia 7 informa tolerância, com a mesma data-limite', async () => {
    const service = comAssinatura();
    for (const agora of [apos(0), apos(3), apos(PRAZO_TOLERANCIA_DIAS, -1)]) {
      await expect(service.consultar(personal, agora)).resolves.toMatchObject({
        estado: 'expirada', acesso: 'em-tolerancia', vigenciaFim: vigenciaFim.toISOString(), toleranciaFim,
      });
    }
  });

  it('a partir do dia 8 informa modo de consulta e preserva o limite de alunos ativos', async () => {
    const service = comAssinatura();
    for (const agora of [apos(PRAZO_TOLERANCIA_DIAS), apos(90)]) {
      await expect(service.consultar(personal, agora)).resolves.toMatchObject({
        estado: 'expirada', acesso: 'em-consulta', toleranciaFim, limiteAlunosAtivos: 10, vinculosAtivos: 4,
      });
    }
  });

  it('renovação cancelada segue vigente até o fim e depois entra em tolerância', async () => {
    const service = montar({ vigenciaInicio, vigenciaFim, canceladaEm: apos(-5) });
    await expect(service.consultar(personal, apos(-1))).resolves.toMatchObject({ estado: 'cancelada', acesso: 'vigente' });
    await expect(service.consultar(personal, apos(1))).resolves.toMatchObject({ estado: 'expirada', acesso: 'em-tolerancia' });
  });

  it('quem nunca teve assinatura não recebe acesso nem data-limite', async () => {
    const semLinha = await montar(null).consultar(personal, apos(400));
    expect(semLinha).toMatchObject({ estado: 'sem-assinatura' });
    expect(semLinha).not.toHaveProperty('acesso');
    expect(semLinha).not.toHaveProperty('toleranciaFim');
    // Expiração avulsa, sem ativação: a projeção existe, mas a conta nunca teve vigência.
    const avulsa = await montar({ vigenciaInicio: null, vigenciaFim, canceladaEm: null }).consultar(personal, apos(400));
    expect(avulsa).not.toHaveProperty('acesso');
    expect(avulsa).not.toHaveProperty('toleranciaFim');
  });
});
