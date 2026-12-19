import { ServiceUnavailableException } from '@nestjs/common';

import type { FilaConviteAcompanhamentoService } from '../convites-acompanhamento/fila-convite-acompanhamento.service';
import type { PrismaService } from '../prisma/prisma.service';

import { AssinaturaProfissionalService } from './assinatura-profissional.service';
import { OFERTA_ASSINATURA_PROFISSIONAL } from './oferta-assinatura-profissional';
import type { EventoCobranca, TipoEventoCobranca } from './projecao-assinatura';
import { ProvedorCobrancaEmMemoria } from './provedor-cobranca-em-memoria';

const DIA = 24 * 60 * 60 * 1_000;
const agora = new Date('2027-03-10T12:00:00.000Z');
const em = (dias: number) => new Date(agora.getTime() + dias * DIA);
const vagas = OFERTA_ASSINATURA_PROFISSIONAL.assinatura.vagas;
const personal = 'personal-1';

function evento(eventoId: string, tipo: TipoEventoCobranca, ocorridoEm: Date, vigencia: (Date | null)[] = [], userId = personal): EventoCobranca {
  return { provedor: 'teste', eventoId, userId, tipo, ocorridoEm, vigenciaInicio: vigencia[0] ?? null, vigenciaFim: vigencia[1] ?? null };
}

/** Banco falso mínimo que IMPÕE a UNIQUE (provedor, evento_id), como o schema. */
function bancoFalso(contas: string[], limites: Record<string, number> = {}) {
  const eventos: (EventoCobranca & { userId: string })[] = [];
  const assinaturas = new Map<string, Record<string, unknown>>();
  const sql: string[] = [];
  const tx = {
    $queryRaw: jest.fn((partes: TemplateStringsArray) => { sql.push(partes.join('?')); return Promise.resolve([{ locked: 1 }]); }),
    $executeRaw: jest.fn((partes: TemplateStringsArray, capacidade: number, userId: string) => {
      sql.push(partes.join('?'));
      if (userId in limites) limites[userId] = Math.max(limites[userId], capacidade);
      return Promise.resolve(1);
    }),
    user: { findUnique: jest.fn(({ where }: { where: { id: string } }) => Promise.resolve(contas.includes(where.id) ? { id: where.id } : null)) },
    eventoAssinaturaProfissional: {
      createMany: jest.fn(({ data, skipDuplicates }: { data: EventoCobranca[]; skipDuplicates: boolean }) => {
        for (const novo of data) {
          const repetido = eventos.some((e) => e.provedor === novo.provedor && e.eventoId === novo.eventoId);
          if (repetido && !skipDuplicates) throw new Error('Unique constraint failed');
          if (!repetido) eventos.push(novo);
        }
        return Promise.resolve({ count: data.length });
      }),
      findMany: jest.fn(({ where }: { where: { userId: string } }) => Promise.resolve(eventos.filter((e) => e.userId === where.userId))),
    },
    assinaturaProfissional: {
      upsert: jest.fn(({ where, create }: { where: { userId: string }; create: Record<string, unknown> }) => {
        assinaturas.set(where.userId, create);
        return Promise.resolve(create);
      }),
      findUnique: jest.fn(({ where }: { where: { userId: string } }) => Promise.resolve(assinaturas.get(where.userId) ?? null)),
    },
    cadastroProfissional: {
      findUnique: jest.fn(({ where }: { where: { userId: string } }) => Promise.resolve(
        where.userId in limites ? { limiteAlunosAtivos: limites[where.userId] } : null,
      )),
    },
    vinculoAcompanhamento: { count: jest.fn(() => Promise.resolve(3)) },
  };
  const prisma = { ...tx, $transaction: jest.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)) };
  return { prisma, eventos, assinaturas, limites, sql };
}

function montar(contas = [personal], limites: Record<string, number> = { [personal]: 1 }) {
  const banco = bancoFalso(contas, limites);
  const fila = { reconciliar: jest.fn(() => Promise.resolve()) };
  const provedor = new ProvedorCobrancaEmMemoria();
  const service = new AssinaturaProfissionalService(
    banco.prisma as unknown as PrismaService, fila as unknown as FilaConviteAcompanhamentoService, provedor,
  );
  return { ...banco, fila, provedor, service };
}

const ativacao = evento('ativacao', 'ATIVACAO', em(-40), [em(-40), em(-10)]);
const renovacao = evento('renovacao', 'RENOVACAO', em(-10), [em(-10), em(20)]);

describe('AssinaturaProfissionalService', () => {
  it('sem assinatura, devolve a oferta configurada e o limite do cadastro', async () => {
    const { service } = montar();
    await expect(service.consultar(personal, agora)).resolves.toEqual({
      estado: 'sem-assinatura', vigenciaInicio: null, vigenciaFim: null,
      limiteAlunosAtivos: 1, vinculosAtivos: 3, oferta: OFERTA_ASSINATURA_PROFISSIONAL,
    });
  });

  it('conta sem cadastro profissional não tem limite de alunos ativos', async () => {
    const { service } = montar([personal], {});
    await expect(service.consultar(personal, agora)).resolves.toMatchObject({ limiteAlunosAtivos: null });
  });

  it('a assinatura confirmada eleva o limite de alunos ativos às vagas da oferta e preenche a fila', async () => {
    const { service, fila, limites, sql, assinaturas } = montar();
    await service.processarEventos([ativacao, renovacao], agora);

    expect(limites[personal]).toBe(vagas);
    expect(assinaturas.get(personal)).toMatchObject({ capacidade: vagas, vigenciaInicio: em(-10), vigenciaFim: em(20) });
    expect(sql[0]).toContain('pg_advisory_xact_lock(hashtextextended(');
    expect(sql.at(-1)).toContain('GREATEST(limite_alunos_ativos');
    expect(fila.reconciliar).toHaveBeenCalledWith(personal);
    await expect(service.consultar(personal, agora)).resolves.toMatchObject({
      estado: 'ativa', vigenciaInicio: em(-10).toISOString(), vigenciaFim: em(20).toISOString(), limiteAlunosAtivos: vagas,
    });
  });

  it('nunca reduz um limite já maior que as vagas da assinatura', async () => {
    const { service, limites } = montar([personal], { [personal]: vagas + 7 });
    await service.processarEventos([renovacao], agora);
    expect(limites[personal]).toBe(vagas + 7);
  });

  it('eventos repetidos e em ordem trocada chegam à mesma vigência, gravando cada evento uma vez', async () => {
    const direta = montar();
    await direta.service.processarEventos([ativacao], agora);
    await direta.service.processarEventos([renovacao], agora);

    const trocada = montar();
    await trocada.service.processarEventos([renovacao, renovacao], agora);
    await trocada.service.processarEventos([ativacao], agora);
    await trocada.service.processarEventos([renovacao, ativacao], agora);

    expect(trocada.eventos).toHaveLength(2);
    expect(trocada.assinaturas.get(personal)).toEqual(direta.assinaturas.get(personal));
    expect(trocada.limites[personal]).toBe(vagas);
    await expect(trocada.service.consultar(personal, agora)).resolves.toEqual(await direta.service.consultar(personal, agora));
  });

  it('a expiração atrasada, anterior à renovação, não tira o acesso vigente', async () => {
    const { service } = montar();
    await service.processarEventos([renovacao], agora);
    await service.processarEventos([evento('expiracao', 'EXPIRACAO', em(-11))], agora);
    await expect(service.consultar(personal, agora)).resolves.toMatchObject({ estado: 'ativa', vigenciaFim: em(20).toISOString() });
  });

  it('a assinatura expirada não eleva o limite nem mexe na fila', async () => {
    const { service, fila, limites } = montar();
    await service.processarEventos([ativacao, evento('expiracao', 'EXPIRACAO', em(-10))], agora);
    expect(limites[personal]).toBe(1);
    expect(fila.reconciliar).not.toHaveBeenCalled();
    await expect(service.consultar(personal, agora)).resolves.toMatchObject({ estado: 'expirada', vigenciaFim: em(-10).toISOString() });
  });

  it('o cancelamento mantém o estado cancelada e o acesso até o fim da vigência', async () => {
    const { service, limites } = montar();
    await service.processarEventos([evento('cancelamento', 'CANCELAMENTO', em(-1)), renovacao], agora);
    expect(limites[personal]).toBe(vagas);
    await expect(service.consultar(personal, agora)).resolves.toMatchObject({ estado: 'cancelada', vigenciaFim: em(20).toISOString() });
  });

  it('ignora evento que concede acesso sem vigência válida', async () => {
    const { service, eventos, prisma } = montar();
    await service.processarEventos([
      evento('sem-fim', 'ATIVACAO', em(-1), [em(-1), null]),
      evento('invertida', 'RENOVACAO', em(-1), [em(5), em(2)]),
    ], agora);
    expect(eventos).toHaveLength(0);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('ignora eventos de conta inexistente sem gravar nada', async () => {
    const { service, eventos, fila } = montar();
    await service.processarEventos([evento('orfao', 'ATIVACAO', em(-1), [em(-1), em(9)], 'fantasma')], agora);
    expect(eventos).toHaveLength(0);
    expect(fila.reconciliar).not.toHaveBeenCalled();
  });

  it('processa cada conta em sua própria transação', async () => {
    const outra = 'personal-2';
    const { service, prisma, limites } = montar([personal, outra], { [personal]: 0, [outra]: 0 });
    await service.processarEventos([renovacao, evento('outra', 'ATIVACAO', em(-1), [em(-1), em(9)], outra)], agora);
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    expect(limites).toEqual({ [personal]: vagas, [outra]: vagas });
  });

  it('a falha ao reconciliar a fila não desfaz a assinatura gravada', async () => {
    const { service, fila } = montar();
    fila.reconciliar.mockRejectedValueOnce(new Error('fila fora do ar'));
    await expect(service.processarEventos([renovacao], agora)).resolves.toBeUndefined();
    await expect(service.consultar(personal, agora)).resolves.toMatchObject({ estado: 'ativa' });
  });

  describe('restaurar', () => {
    const futura = evento('restauracao', 'RESTAURACAO', new Date(Date.now() - DIA), [new Date(Date.now() - DIA), new Date(Date.now() + 9 * DIA)]);

    it('reconsulta a porta do provedor e reaplica o acesso adquirido', async () => {
      const { service, provedor, limites } = montar();
      provedor.publicar(futura);
      await expect(service.restaurar(personal)).resolves.toMatchObject({
        estado: 'ativa', vigenciaFim: futura.vigenciaFim!.toISOString(), limiteAlunosAtivos: vagas,
      });
      expect(limites[personal]).toBe(vagas);
    });

    it('é idempotente: restaurar de novo não duplica eventos nem muda a vigência', async () => {
      const { service, provedor, eventos } = montar();
      provedor.publicar(futura);
      const primeira = await service.restaurar(personal);
      await expect(service.restaurar(personal)).resolves.toEqual(primeira);
      expect(eventos).toHaveLength(1);
    });

    it('sem nada no provedor, a conta continua sem assinatura', async () => {
      const { service, prisma } = montar();
      await expect(service.restaurar(personal)).resolves.toMatchObject({ estado: 'sem-assinatura' });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('não aplica eventos de outra conta devolvidos pelo adaptador', async () => {
      const { service, eventos } = montar([personal, 'personal-2']);
      const provedorIndiscreto = { consultarEventos: () => Promise.resolve([{ ...futura, userId: 'personal-2' }]) };
      Object.assign(service, { provedor: provedorIndiscreto });
      await expect(service.restaurar(personal)).resolves.toMatchObject({ estado: 'sem-assinatura' });
      expect(eventos).toHaveLength(0);
    });

    it('responde 503 quando o provedor não responde, sem alterar a assinatura', async () => {
      const { service, provedor, eventos } = montar();
      provedor.publicar(futura);
      provedor.falharNaProximaConsulta();
      await expect(service.restaurar(personal)).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(eventos).toHaveLength(0);
      await expect(service.restaurar(personal)).resolves.toMatchObject({ estado: 'ativa' });
    });
  });
});

describe('ProvedorCobrancaEmMemoria', () => {
  it('devolve só os eventos da conta consultada e esquece tudo ao limpar', async () => {
    const provedor = new ProvedorCobrancaEmMemoria();
    provedor.publicar(ativacao, evento('outra', 'ATIVACAO', em(0), [em(0), em(1)], 'personal-2'));
    await expect(provedor.consultarEventos(personal)).resolves.toEqual([ativacao]);
    provedor.falharNaProximaConsulta();
    provedor.limpar();
    await expect(provedor.consultarEventos(personal)).resolves.toEqual([]);
  });
});
