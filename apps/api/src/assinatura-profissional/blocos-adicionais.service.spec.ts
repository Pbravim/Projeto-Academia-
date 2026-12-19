import { ServiceUnavailableException } from '@nestjs/common';

import type { FilaConviteAcompanhamentoService } from '../convites-acompanhamento/fila-convite-acompanhamento.service';
import type { PrismaService } from '../prisma/prisma.service';

import { AssinaturaProfissionalService } from './assinatura-profissional.service';
import { OFERTA_ASSINATURA_PROFISSIONAL } from './oferta-assinatura-profissional';
import type { EventoCobranca } from './projecao-assinatura';
import type { EventoBlocoAdicional, TipoEventoBlocoAdicional } from './projecao-blocos-adicionais';
import { ProvedorCobrancaEmMemoria } from './provedor-cobranca-em-memoria';

const DIA = 24 * 60 * 60 * 1_000;
const agora = new Date('2027-03-10T12:00:00.000Z');
const em = (dias: number) => new Date(agora.getTime() + dias * DIA);
const { assinatura: { vagas }, blocoAdicional: { vagas: vagasDoBloco } } = OFERTA_ASSINATURA_PROFISSIONAL;
const personal = 'personal-1';
const outra = 'personal-2';

const ativacao = (userId = personal, fim = em(20)): EventoCobranca => ({
  provedor: 'teste', eventoId: `ativacao-${userId}`, userId, tipo: 'ATIVACAO', ocorridoEm: em(-10), vigenciaInicio: em(-10), vigenciaFim: fim,
});

function bloco(
  eventoId: string, blocoId: string, tipo: TipoEventoBlocoAdicional, ocorridoEm: Date, vigencia: (Date | null)[] = [], userId = personal,
): EventoBlocoAdicional {
  return { provedor: 'teste', eventoId, userId, blocoId, tipo, ocorridoEm, vigenciaInicio: vigencia[0] ?? null, vigenciaFim: vigencia[1] ?? null };
}
const contratacao = (blocoId = 'bloco-a', eventoId = `contratacao-${blocoId}`) => bloco(eventoId, blocoId, 'CONTRATACAO', em(-5), [em(-5), em(25)]);

interface BlocoGravado { provedor: string; blocoId: string; userId: string; vigenciaInicio: Date | null; vigenciaFim: Date | null }
interface AssinaturaGravada { capacidade: number; blocosAdicionais: number; capacidadeAplicada?: number; limiteAlunosAtivosAnterior?: number }

/** Banco falso que impõe as UNIQUE do schema e reproduz as consultas SQL dos blocos adicionais. */
function bancoFalso(contas: string[], limites: Record<string, number>) {
  const eventosAssinatura: EventoCobranca[] = [];
  const eventosDeBlocos: EventoBlocoAdicional[] = [];
  const blocos: BlocoGravado[] = [];
  const assinaturas = new Map<string, AssinaturaGravada>();
  /** Relógio do banco falso; `aoTravar` simula o tempo que passa enquanto a transação espera o lock. */
  const relogio: { agora?: Date; leituras: number; aoTravar?: () => void } = { leituras: 0 };
  const horaDoBanco = () => relogio.agora ?? new Date();
  const vigentes = (userId: string, quando: Date) =>
    blocos.filter((b) => b.userId === userId && b.vigenciaInicio && b.vigenciaFim && b.vigenciaFim > quando).length;

  function gravarUnicos<E extends { provedor: string; eventoId: string }>(tabela: E[], data: E[], skipDuplicates: boolean) {
    for (const novo of data) {
      const repetido = tabela.some((e) => e.provedor === novo.provedor && e.eventoId === novo.eventoId);
      if (repetido && !skipDuplicates) throw new Error('Unique constraint failed');
      if (!repetido) tabela.push(novo);
    }
    return Promise.resolve({ count: data.length });
  }

  function executar(texto: string, valores: unknown[]): void {
    if (texto.includes('INSERT INTO blocos_adicionais')) {
      const [provedor, blocoId, userId, vigenciaInicio, vigenciaFim] = valores as [string, string, string, Date | null, Date | null];
      const gravado = blocos.find((b) => b.provedor === provedor && b.blocoId === blocoId);
      if (!gravado) blocos.push({ provedor, blocoId, userId, vigenciaInicio, vigenciaFim });
      else if (gravado.userId === userId) Object.assign(gravado, { vigenciaInicio, vigenciaFim });
    } else if (texto.includes('WITH concedida')) {
      const [userId, capacidade] = valores as [string, number];
      const gravada = assinaturas.get(userId);
      const aplicada = gravada?.capacidadeAplicada;
      if (!gravada || aplicada === undefined || aplicada <= capacidade) return;
      if (limites[userId] === aplicada) limites[userId] = Math.max(capacidade, gravada.limiteAlunosAtivosAnterior ?? 0);
      gravada.capacidadeAplicada = capacidade;
    } else if (texto.includes('SET limite_alunos_ativos_anterior')) {
      const gravada = assinaturas.get(valores[0] as string);
      if (gravada && gravada.limiteAlunosAtivosAnterior === undefined && (valores[0] as string) in limites) {
        gravada.limiteAlunosAtivosAnterior = limites[valores[0] as string];
      }
    } else {
      const [capacidade, userId] = valores as [number, string];
      if (userId in limites) limites[userId] = Math.max(limites[userId], capacidade);
    }
  }

  function consultarSql(texto: string, valores: unknown[]): unknown[] {
    if (texto.includes('AS blocos')) return [{ blocos: vigentes(valores[0] as string, valores[1] as Date) }];
    if (texto.includes('a.blocos_adicionais >')) {
      const [aposUserId, quando, limite] = valores as [string, Date | null, number];
      return [...assinaturas].filter(([userId, a]) => userId > aposUserId && a.blocosAdicionais > vigentes(userId, quando ?? horaDoBanco()))
        .map(([userId]) => ({ userId })).sort((a, b) => a.userId.localeCompare(b.userId)).slice(0, limite);
    }
    if (texto.includes('clock_timestamp() AS agora')) { relogio.leituras += 1; return [{ agora: horaDoBanco() }]; }
    relogio.aoTravar?.();
    return [{ locked: 1 }];
  }

  const tx = {
    $queryRaw: jest.fn((partes: TemplateStringsArray, ...valores: unknown[]) => Promise.resolve(consultarSql(partes.join('?'), valores))),
    $executeRaw: jest.fn((partes: TemplateStringsArray, ...valores: unknown[]) => { executar(partes.join('?'), valores); return Promise.resolve(1); }),
    user: { findUnique: jest.fn(({ where }: { where: { id: string } }) => Promise.resolve(contas.includes(where.id) ? { id: where.id } : null)) },
    eventoAssinaturaProfissional: {
      createMany: jest.fn(({ data, skipDuplicates }: { data: EventoCobranca[]; skipDuplicates: boolean }) => gravarUnicos(eventosAssinatura, data, skipDuplicates)),
      findMany: jest.fn(({ where }: { where: { userId: string | { not: string } } }) =>
        Promise.resolve(typeof where.userId === 'string' ? eventosAssinatura.filter((e) => e.userId === where.userId) : [])),
    },
    eventoBlocoAdicional: {
      createMany: jest.fn(({ data, skipDuplicates }: { data: EventoBlocoAdicional[]; skipDuplicates: boolean }) => gravarUnicos(eventosDeBlocos, data, skipDuplicates)),
      findMany: jest.fn(({ where }: { where: { userId: string; blocoId: { in: string[] } } }) =>
        Promise.resolve(eventosDeBlocos.filter((e) => e.userId === where.userId && where.blocoId.in.includes(e.blocoId)))),
    },
    blocoAdicional: {
      findMany: jest.fn(({ where }: { where: { userId: { not: string }; OR: { provedor: string; blocoId: string }[] } }) =>
        Promise.resolve(blocos.filter((b) => b.userId !== where.userId.not
          && where.OR.some((chave) => chave.provedor === b.provedor && chave.blocoId === b.blocoId)))),
    },
    assinaturaProfissional: {
      upsert: jest.fn(({ where, create, update }: { where: { userId: string }; create: AssinaturaGravada; update: AssinaturaGravada }) => {
        const gravada = { ...assinaturas.get(where.userId), ...(assinaturas.has(where.userId) ? update : create) };
        assinaturas.set(where.userId, gravada);
        return Promise.resolve(gravada);
      }),
      findUnique: jest.fn(({ where }: { where: { userId: string } }) => Promise.resolve(assinaturas.get(where.userId) ?? null)),
    },
    cadastroProfissional: {
      findUnique: jest.fn(({ where }: { where: { userId: string } }) =>
        Promise.resolve(where.userId in limites ? { limiteAlunosAtivos: limites[where.userId] } : null)),
    },
    vinculoAcompanhamento: { count: jest.fn(() => Promise.resolve(3)) },
  };
  const prisma = { ...tx, $transaction: jest.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)) };
  return { prisma, eventosDeBlocos, blocos, assinaturas, limites, relogio };
}

function montar(limites: Record<string, number> = { [personal]: 1 }, contas = [personal, outra]) {
  const banco = bancoFalso(contas, limites);
  const fila = { reconciliar: jest.fn(() => Promise.resolve()) };
  const provedor = new ProvedorCobrancaEmMemoria();
  const service = new AssinaturaProfissionalService(
    banco.prisma as unknown as PrismaService, fila as unknown as FilaConviteAcompanhamentoService, provedor,
  );
  const avisos = jest.spyOn(service['logger'], 'warn').mockImplementation(() => undefined);
  return { ...banco, fila, provedor, service, avisos };
}

async function comAssinatura(limites?: Record<string, number>) {
  const montado = montar(limites);
  await montado.service.processarEventos([ativacao()], agora);
  montado.fila.reconciliar.mockClear();
  return montado;
}

describe('blocos adicionais de vagas', () => {
  it('o bloco confirmado soma as vagas do bloco à capacidade, eleva o limite e preenche a fila', async () => {
    const { service, limites, fila, assinaturas } = await comAssinatura();
    expect(limites[personal]).toBe(vagas);
    await expect(service.consultar(personal, agora)).resolves.toMatchObject({ capacidadeTotal: vagas, blocosAdicionais: 0 });

    await service.processarEventosDeBlocos([contratacao()], agora);

    expect(limites[personal]).toBe(vagas + vagasDoBloco);
    expect(assinaturas.get(personal)).toMatchObject({
      capacidade: vagas + vagasDoBloco, blocosAdicionais: 1, capacidadeAplicada: vagas + vagasDoBloco,
    });
    expect(fila.reconciliar).toHaveBeenCalledWith(personal);
    await expect(service.consultar(personal, agora)).resolves.toMatchObject({
      estado: 'ativa', limiteAlunosAtivos: vagas + vagasDoBloco, capacidadeTotal: vagas + vagasDoBloco, blocosAdicionais: 1,
      oferta: OFERTA_ASSINATURA_PROFISSIONAL,
    });
  });

  it('confirmações duplicadas ou fora de ordem do mesmo bloco não dobram a capacidade', async () => {
    const { service, limites, eventosDeBlocos, blocos } = await comAssinatura();
    const renovacao = bloco('renovacao-a', 'bloco-a', 'RENOVACAO', em(-1), [em(25), em(55)]);
    const reconfirmacao = contratacao('bloco-a', 'contratacao-a-de-novo');

    await service.processarEventosDeBlocos([renovacao, renovacao], agora);
    await service.processarEventosDeBlocos([contratacao(), reconfirmacao], agora);
    await service.processarEventosDeBlocos([contratacao(), renovacao, reconfirmacao], agora);

    expect(eventosDeBlocos).toHaveLength(3);
    expect(blocos).toEqual([{ provedor: 'teste', blocoId: 'bloco-a', userId: personal, vigenciaInicio: em(25), vigenciaFim: em(55) }]);
    expect(limites[personal]).toBe(vagas + vagasDoBloco);
    await expect(service.consultar(personal, agora)).resolves.toMatchObject({ blocosAdicionais: 1 });
  });

  it('cada bloco distinto soma as suas vagas', async () => {
    const { service, limites } = await comAssinatura();
    await service.processarEventosDeBlocos([contratacao('bloco-a'), contratacao('bloco-b')], agora);
    expect(limites[personal]).toBe(vagas + 2 * vagasDoBloco);
    await expect(service.consultar(personal, agora)).resolves.toMatchObject({ capacidadeTotal: vagas + 2 * vagasDoBloco, blocosAdicionais: 2 });
  });

  it('o bloco que chega antes da assinatura só vale quando ela é confirmada', async () => {
    const { service, limites, fila, assinaturas } = montar();
    await service.processarEventosDeBlocos([contratacao()], agora);
    expect(limites[personal]).toBe(1);
    expect(assinaturas.has(personal)).toBe(false);
    expect(fila.reconciliar).not.toHaveBeenCalled();

    await service.processarEventos([ativacao()], agora);
    expect(limites[personal]).toBe(vagas + vagasDoBloco);
    expect(fila.reconciliar).toHaveBeenCalledWith(personal);
  });

  it('com a assinatura vencida, o bloco é registrado mas não eleva o limite nem mexe na fila', async () => {
    const { service, limites, fila, assinaturas } = montar();
    await service.processarEventos([ativacao(personal, em(-1))], agora);
    await service.processarEventosDeBlocos([contratacao()], agora);
    expect(limites[personal]).toBe(1);
    expect(fila.reconciliar).not.toHaveBeenCalled();
    expect(assinaturas.get(personal)).toMatchObject({ capacidade: vagas + vagasDoBloco, blocosAdicionais: 1 });
    expect(assinaturas.get(personal)?.capacidadeAplicada).toBeUndefined();
  });

  it('a expiração do bloco devolve o limite à capacidade restante, e a expiração atrasada não derruba a renovação', async () => {
    const { service, limites } = await comAssinatura();
    await service.processarEventosDeBlocos([contratacao('bloco-a'), contratacao('bloco-b')], agora);

    await service.processarEventosDeBlocos([bloco('expiracao-a', 'bloco-a', 'EXPIRACAO', em(-1))], agora);
    expect(limites[personal]).toBe(vagas + vagasDoBloco);
    await expect(service.consultar(personal, agora)).resolves.toMatchObject({ capacidadeTotal: vagas + vagasDoBloco, blocosAdicionais: 1 });

    await service.processarEventosDeBlocos([bloco('renovacao-b', 'bloco-b', 'RENOVACAO', em(-1), [em(25), em(55)])], agora);
    await service.processarEventosDeBlocos([bloco('expiracao-b-atrasada', 'bloco-b', 'EXPIRACAO', em(-2))], agora);
    expect(limites[personal]).toBe(vagas + vagasDoBloco);
  });

  it('cancelar a renovação mantém as vagas até o fim do período pago', async () => {
    const { service, limites } = await comAssinatura();
    await service.processarEventosDeBlocos([contratacao(), bloco('cancelamento-a', 'bloco-a', 'CANCELAMENTO', em(-1))], agora);
    expect(limites[personal]).toBe(vagas + vagasDoBloco);
  });

  it('o fim do bloco nunca baixa o limite para menos do que o cadastro tinha antes da assinatura', async () => {
    const anterior = vagas + 2;
    const { service, limites } = await comAssinatura({ [personal]: anterior });
    expect(limites[personal]).toBe(anterior);
    await service.processarEventosDeBlocos([contratacao()], agora);
    expect(limites[personal]).toBe(vagas + vagasDoBloco);

    await service.processarEventosDeBlocos([bloco('expiracao-a', 'bloco-a', 'EXPIRACAO', em(-1))], agora);
    expect(limites[personal]).toBe(anterior);
  });

  it('não baixa um limite que não foi a assinatura que concedeu', async () => {
    const { service, limites } = await comAssinatura();
    await service.processarEventosDeBlocos([contratacao()], agora);
    limites[personal] = 40;
    await service.processarEventosDeBlocos([bloco('expiracao-a', 'bloco-a', 'EXPIRACAO', em(-1))], agora);
    expect(limites[personal]).toBe(40);
  });

  it('o bloco que vence sem evento do provedor deixa de somar vagas na varredura', async () => {
    const { service, limites, fila } = await comAssinatura();
    await service.processarEventos([{ ...ativacao(), eventoId: 'renovacao', tipo: 'RENOVACAO', ocorridoEm: em(-1), vigenciaFim: em(90) }], agora);
    await service.processarEventosDeBlocos([contratacao()], agora);
    fila.reconciliar.mockClear();

    await service.reaplicarCapacidadesVencidas(em(24));
    expect(limites[personal]).toBe(vagas + vagasDoBloco);

    await service.reaplicarCapacidadesVencidas(em(25));
    expect(limites[personal]).toBe(vagas);
    await expect(service.consultar(personal, em(25))).resolves.toMatchObject({ capacidadeTotal: vagas, blocosAdicionais: 0 });
    expect(fila.reconciliar).not.toHaveBeenCalled();
  });

  it('o bloco que vence com a assinatura já vencida também devolve o limite, e a consulta não diverge do limite', async () => {
    const { service, limites, assinaturas } = await comAssinatura();
    const curto = bloco('contratacao-curta', 'bloco-a', 'CONTRATACAO', em(-5), [em(-5), em(22)]);
    await service.processarEventosDeBlocos([curto], agora);
    expect(limites[personal]).toBe(vagas + vagasDoBloco);

    // A assinatura venceu em em(20); em em(21) está na tolerância e o bloco ainda vale.
    await service.reaplicarCapacidadesVencidas(em(21));
    expect(limites[personal]).toBe(vagas + vagasDoBloco);

    // Em em(23) o bloco venceu, ainda na tolerância: a varredura seleciona a conta e baixa o limite.
    await service.reaplicarCapacidadesVencidas(em(23));
    expect(limites[personal]).toBe(vagas);
    expect(assinaturas.get(personal)).toMatchObject({ capacidade: vagas, blocosAdicionais: 0, capacidadeAplicada: vagas });
    await expect(service.consultar(personal, em(23))).resolves.toMatchObject({
      acesso: 'em-tolerancia', limiteAlunosAtivos: vagas, capacidadeTotal: vagas, blocosAdicionais: 0,
    });

    // A renovação posterior reencontra a capacidade da oferta, sem resíduo do bloco.
    await service.processarEventos([{ ...ativacao(), eventoId: 'renovacao', tipo: 'RENOVACAO', ocorridoEm: em(24), vigenciaInicio: em(24), vigenciaFim: em(54) }], em(25));
    expect(limites[personal]).toBe(vagas);
  });

  it('a expiração do bloco que chega com a assinatura em consulta devolve o limite sem baixar do limite anterior', async () => {
    const anterior = vagas + 2;
    const { service, limites } = await comAssinatura({ [personal]: anterior });
    await service.processarEventosDeBlocos([contratacao()], agora);
    await service.processarEventosDeBlocos([bloco('expiracao-a', 'bloco-a', 'EXPIRACAO', em(29))], em(40));
    expect(limites[personal]).toBe(anterior);
  });

  it('a varredura anda por cursor: a conta que sempre falha não segura as seguintes, e o cursor recomeça no fim', async () => {
    const contas = ['conta-a', 'conta-b', 'conta-c'];
    const { service, limites, prisma } = montar(Object.fromEntries(contas.map((conta) => [conta, 1])), contas);
    for (const conta of contas) {
      await service.processarEventos([ativacao(conta, em(90))], agora);
      await service.processarEventosDeBlocos([bloco(`curto-${conta}`, `bloco-${conta}`, 'CONTRATACAO', em(-5), [em(-5), em(10)], conta)], agora);
    }
    jest.spyOn(service['logger'], 'error').mockImplementation(() => undefined);
    Object.assign(service, { limitePorVarredura: 1 });
    const consultasDaVarredura = () => prisma.$queryRaw.mock.calls
      .filter(([partes]) => partes.join('?').includes('a.blocos_adicionais >')).map(([, aposUserId]) => aposUserId);

    prisma.$transaction.mockRejectedValueOnce(new Error('falha permanente'));
    await service.reaplicarCapacidadesVencidas(em(15));
    await service.reaplicarCapacidadesVencidas(em(15));
    await service.reaplicarCapacidadesVencidas(em(15));
    expect(limites).toEqual({ 'conta-a': vagas + vagasDoBloco, 'conta-b': vagas, 'conta-c': vagas });

    // Fim da lista: a quarta passagem não acha nada depois de conta-c e zera o cursor; a quinta retoma conta-a.
    await service.reaplicarCapacidadesVencidas(em(15));
    await service.reaplicarCapacidadesVencidas(em(15));
    expect(consultasDaVarredura()).toEqual(['', 'conta-a', 'conta-b', 'conta-c', '']);
    expect(limites['conta-a']).toBe(vagas);
  });

  it('sem instante informado, usa o relógio do banco lido depois do lock da conta', async () => {
    const { service, limites, relogio, prisma } = await comAssinatura();
    const curto = bloco('contratacao-curta', 'bloco-a', 'CONTRATACAO', em(-5), [em(-5), em(1)]);
    // Enquanto a transação espera o lock, o bloco chega ao fim da vigência.
    relogio.aoTravar = () => { relogio.agora = em(2); };

    await service.processarEventosDeBlocos([curto]);

    expect(relogio.leituras).toBe(1);
    expect(limites[personal]).toBe(vagas);
    const comandos = prisma.$queryRaw.mock.calls.map(([partes]) => partes.join('?'));
    expect(comandos.findIndex((texto) => texto.includes('clock_timestamp() AS agora')))
      .toBeGreaterThan(comandos.map((texto) => texto.includes('pg_advisory_xact_lock')).lastIndexOf(true));

    relogio.aoTravar = undefined;
    relogio.agora = em(3);
    await service.reaplicarCapacidadesVencidas();
    await service.processarEventos([ativacao()]);
    expect(relogio.leituras).toBe(2);
  });

  it('a falha ao reaplicar uma conta é registrada e não interrompe a varredura das demais', async () => {
    const { service, limites, prisma } = await comAssinatura({ [personal]: 1, [outra]: 1 });
    await service.processarEventos([ativacao(outra)], agora);
    const curto = (blocoId: string, userId: string) => bloco(`contratacao-${blocoId}`, blocoId, 'CONTRATACAO', em(-5), [em(-5), em(10)], userId);
    await service.processarEventosDeBlocos([curto('bloco-a', personal), curto('bloco-b', outra)], agora);
    const erros = jest.spyOn(service['logger'], 'error').mockImplementation(() => undefined);
    prisma.$transaction.mockRejectedValueOnce(new Error('banco fora do ar'));

    // Os blocos venceram e as assinaturas seguem vigentes: a primeira conta falha, a segunda é reaplicada.
    await expect(service.reaplicarCapacidadesVencidas(em(15))).resolves.toBeUndefined();

    expect(erros).toHaveBeenCalledTimes(1);
    expect(erros.mock.calls[0][0]).toContain(personal);
    expect(limites).toEqual({ [personal]: vagas + vagasDoBloco, [outra]: vagas });
  });

  it('ignora evento sem bloco identificado ou que concede vagas sem vigência válida', async () => {
    const { service, eventosDeBlocos, prisma, avisos } = await comAssinatura();
    prisma.$transaction.mockClear();
    await service.processarEventosDeBlocos([
      bloco('sem-bloco', '', 'CONTRATACAO', em(-1), [em(-1), em(29)]),
      bloco('sem-fim', 'bloco-a', 'CONTRATACAO', em(-1), [em(-1), null]),
      bloco('invertida', 'bloco-a', 'RENOVACAO', em(-1), [em(5), em(2)]),
    ], agora);
    expect(eventosDeBlocos).toHaveLength(0);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(avisos).toHaveBeenCalledTimes(3);
  });

  it('ignora eventos de bloco de conta inexistente sem gravar nada', async () => {
    const { service, eventosDeBlocos, fila } = montar();
    await service.processarEventosDeBlocos([{ ...contratacao(), userId: 'fantasma' }], agora);
    expect(eventosDeBlocos).toHaveLength(0);
    expect(fila.reconciliar).not.toHaveBeenCalled();
  });

  it('o bloco que já pertence a outra conta é avisado, só com identificadores, e não soma vagas a mais ninguém', async () => {
    const { service, limites, eventosDeBlocos, avisos } = await comAssinatura({ [personal]: 1, [outra]: 1 });
    await service.processarEventos([ativacao(outra)], agora);
    await service.processarEventosDeBlocos([contratacao()], agora);
    await service.processarEventosDeBlocos([contratacao()], agora);
    expect(avisos).not.toHaveBeenCalled();

    await service.processarEventosDeBlocos([{ ...contratacao('bloco-a', 'contratacao-alheia'), userId: outra }], agora);

    expect(avisos).toHaveBeenCalledWith(
      `Evento teste/contratacao-alheia ignorado para a conta ${outra}: o bloco bloco-a já pertence à conta ${personal}.`,
    );
    expect(eventosDeBlocos).toHaveLength(1);
    expect(limites).toEqual({ [personal]: vagas + vagasDoBloco, [outra]: vagas });
  });

  describe('restaurar', () => {
    const DIA_REAL = (dias: number) => new Date(Date.now() + dias * DIA);
    const assinaturaReal = (): EventoCobranca => ({ ...ativacao(), ocorridoEm: DIA_REAL(-1), vigenciaInicio: DIA_REAL(-1), vigenciaFim: DIA_REAL(20) });
    const blocoReal = (userId = personal) => bloco('contratacao-real', 'bloco-a', 'CONTRATACAO', DIA_REAL(-1), [DIA_REAL(-1), DIA_REAL(20)], userId);

    it('reaplica também os blocos adicionais que o provedor conhece da conta, de forma idempotente', async () => {
      const { service, provedor, limites, eventosDeBlocos } = montar();
      provedor.publicar(assinaturaReal());
      provedor.publicarDeBlocos(blocoReal(), blocoReal(outra));

      const primeira = await service.restaurar(personal);
      expect(primeira).toMatchObject({ estado: 'ativa', limiteAlunosAtivos: vagas + vagasDoBloco, capacidadeTotal: vagas + vagasDoBloco, blocosAdicionais: 1 });
      await expect(service.restaurar(personal)).resolves.toEqual(primeira);
      expect(eventosDeBlocos).toHaveLength(1);
      expect(limites[personal]).toBe(vagas + vagasDoBloco);

      provedor.limpar();
      await expect(provedor.consultarEventosDeBlocos(personal)).resolves.toEqual([]);
    });

    it('não aplica blocos de outra conta devolvidos pelo adaptador', async () => {
      const { service, eventosDeBlocos } = montar();
      Object.assign(service, { provedor: {
        consultarEventos: () => Promise.resolve([assinaturaReal()]),
        consultarEventosDeBlocos: () => Promise.resolve([blocoReal(outra)]),
      } });
      await expect(service.restaurar(personal)).resolves.toMatchObject({ limiteAlunosAtivos: vagas, blocosAdicionais: 0 });
      expect(eventosDeBlocos).toHaveLength(0);
    });

    it('aceita o adaptador de um canal sem adicionais', async () => {
      const { service } = montar();
      Object.assign(service, { provedor: { consultarEventos: () => Promise.resolve([assinaturaReal()]) } });
      await expect(service.restaurar(personal)).resolves.toMatchObject({ estado: 'ativa', capacidadeTotal: vagas, blocosAdicionais: 0 });
    });

    it('responde 503 quando a consulta dos blocos falha, sem aplicar nada', async () => {
      const { service, prisma } = montar();
      Object.assign(service, { provedor: {
        consultarEventos: () => Promise.resolve([assinaturaReal()]),
        consultarEventosDeBlocos: () => Promise.reject(new Error('provedor fora do ar')),
      } });
      jest.spyOn(service['logger'], 'error').mockImplementation(() => undefined);
      await expect(service.restaurar(personal)).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });
});
