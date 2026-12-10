import { randomUUID } from 'node:crypto';

import { PushNotificacoesService, type PushTransport, PushTransportError } from '../src/chat-acompanhamento/push-notificacoes.service';
import type { PilotoProfissionalService } from '../src/piloto-profissional/piloto-profissional.service';
import { PrismaService } from '../src/prisma/prisma.service';
import type { VinculoAcompanhamentoPolicy } from '../src/vinculos-acompanhamento/vinculo-acompanhamento.policy';

process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

describe('Processador de push (PostgreSQL e transporte fake)', () => {
  const prefixo = `push-e2e-${randomUUID()}`;
  let prisma: PrismaService;

  async function criarEvento(removidaEm: Date | null, criadoEm = new Date()) {
    const suffix = randomUUID();
    const aluno = await prisma.user.create({ data: { email: `${prefixo}-${suffix}@example.test`, password: suffix, name: 'Aluno' } });
    const personal = await prisma.user.create({ data: { email: `${prefixo}-personal-${suffix}@example.test`, password: suffix, name: 'Personal' } });
    const vinculo = await prisma.vinculoAcompanhamento.create({ data: { alunoId: aluno.id, personalId: personal.id, iniciadoEm: new Date() } });
    await prisma.conversaAcompanhamento.create({
      data: { vinculoId: vinculo.id, vinculoAtualId: vinculo.id, alunoId: aluno.id, nomePersonal: 'Personal', iniciadoEm: new Date() },
    });
    const mensagem = await prisma.mensagemAcompanhamento.create({
      data: { vinculoId: vinculo.id, autor: 'aluno', tentativaId: suffix, texto: 'texto privado de fixture', removidaEm },
    });
    const evento = await prisma.pushEvento.create({ data: { mensagemId: mensagem.id, destinatarioId: aluno.id, criadoEm } });
    await prisma.pushDispositivo.create({
      data: { instalacaoId: `instalacao-${suffix}`, contaId: aluno.id, token: `ExponentPushToken[fixture${suffix.replaceAll('-', '')}]`, expiraEm: new Date(Date.now() + 60_000) },
    });
    return { aluno, personal, vinculo, mensagem, evento };
  }

  function service(transporte: PushTransport) {
    return new PushNotificacoesService(
      prisma, {} as VinculoAcompanhamentoPolicy, {} as PilotoProfissionalService, transporte,
    );
  }

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
  });

  beforeEach(() => { process.env.CHAT_PUSH_ENABLED = 'true'; });

  afterEach(async () => {
    await prisma.user.deleteMany({ where: { email: { startsWith: prefixo } } });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('avança além de 50 eventos removidos e ignora filas expiradas', async () => {
    const base = new Date(Date.now() - 2 * 60_000);
    for (let i = 0; i < 50; i += 1) {
      await criarEvento(new Date(), new Date(base.getTime() + i));
    }
    await criarEvento(null, new Date(base.getTime() + 50));
    await criarEvento(null, new Date(Date.now() - 16 * 60_000));
    const enviar = jest.fn().mockResolvedValue({ status: 'ok', ticketId: 'ticket-paginacao' });
    const fake: PushTransport = { enviar, recibos: jest.fn().mockResolvedValue({}) };

    await service(fake).processar();

    expect(enviar).toHaveBeenCalledTimes(1);
    expect(enviar.mock.calls[0][1]).toEqual({ body: 'Nova mensagem', data: { type: 'chat-message' }, ttl: 60, channelId: 'chat-message' });
    expect(await prisma.pushTentativa.count()).toBe(1);
  });

  it('conclui e entrega uma vez 51 eventos no mesmo timestamp PostgreSQL com microssegundos', async () => {
    const suffix = randomUUID();
    const aluno = await prisma.user.create({ data: { email: `${prefixo}-${suffix}@example.test`, password: suffix } });
    const personal = await prisma.user.create({ data: { email: `${prefixo}-personal-${suffix}@example.test`, password: suffix } });
    const vinculo = await prisma.vinculoAcompanhamento.create({ data: { alunoId: aluno.id, personalId: personal.id, iniciadoEm: new Date() } });
    await prisma.conversaAcompanhamento.create({
      data: { vinculoId: vinculo.id, vinculoAtualId: vinculo.id, alunoId: aluno.id, nomePersonal: 'Personal', iniciadoEm: new Date() },
    });
    const mensagens = await Promise.all(Array.from({ length: 51 }, (_, i) => prisma.mensagemAcompanhamento.create({
      data: { vinculoId: vinculo.id, autor: 'aluno', tentativaId: `${suffix}-${i}`, texto: `fixture ${i}` },
    })));
    await prisma.$transaction(async (tx) => {
      for (const mensagem of mensagens) {
        await tx.pushEvento.create({ data: { mensagemId: mensagem.id, destinatarioId: aluno.id } });
      }
      await tx.$executeRaw`UPDATE push_eventos SET criado_em = CURRENT_TIMESTAMP WHERE destinatario_id = ${aluno.id}`;
    });
    await prisma.pushDispositivo.create({
      data: { instalacaoId: `instalacao-${suffix}`, contaId: aluno.id, token: `ExponentPushToken[fixture${suffix.replaceAll('-', '')}]`, expiraEm: new Date(Date.now() + 60_000) },
    });
    const instantes = await prisma.$queryRaw<Array<{ quantos: number; timestamp: string }>>`
      SELECT COUNT(DISTINCT criado_em)::int AS quantos,
        to_char(MIN(criado_em) AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') AS timestamp
      FROM push_eventos WHERE destinatario_id = ${aluno.id}
    `;
    expect(instantes[0].quantos).toBe(1);
    expect(instantes[0].timestamp).toMatch(/\.\d{6}$/);

    const enviar = jest.fn().mockImplementation(async (_token: string, _payload: unknown) => ({ status: 'ok' as const, ticketId: `ticket-${enviar.mock.calls.length}` }));
    const fake: PushTransport = { enviar, recibos: jest.fn().mockResolvedValue({}) };
    const processador = service(fake);
    await processador.processar();
    await processador.processar();

    expect(enviar).toHaveBeenCalledTimes(51);
    expect(await prisma.pushTentativa.count({ where: { evento: { destinatarioId: aluno.id } } })).toBe(51);
  });

  it('avança recibos ausentes após 100 e preserva associação A→B→A contra DeviceNotRegistered atrasado', async () => {
    const suffix = randomUUID();
    const aluno = await prisma.user.create({ data: { email: `${prefixo}-${suffix}@example.test`, password: suffix } });
    const personal = await prisma.user.create({ data: { email: `${prefixo}-personal-${suffix}@example.test`, password: suffix } });
    const vinculo = await prisma.vinculoAcompanhamento.create({ data: { alunoId: aluno.id, personalId: personal.id, iniciadoEm: new Date() } });
    await prisma.conversaAcompanhamento.create({
      data: { vinculoId: vinculo.id, vinculoAtualId: vinculo.id, alunoId: aluno.id, nomePersonal: 'Personal', iniciadoEm: new Date() },
    });
    const mensagens = await Promise.all(Array.from({ length: 101 }, (_, i) => prisma.mensagemAcompanhamento.create({
      data: { vinculoId: vinculo.id, autor: 'aluno', tentativaId: `${suffix}-${i}`, texto: `fixture ${i}`, removidaEm: new Date() },
    })));
    await prisma.$transaction(async (tx) => {
      for (const mensagem of mensagens) {
        await tx.pushEvento.create({ data: { id: `evento-${suffix}-${mensagem.tentativaId}`, mensagemId: mensagem.id, destinatarioId: aluno.id } });
      }
    });
    const eventos = await prisma.pushEvento.findMany({ where: { destinatarioId: aluno.id }, orderBy: { id: 'asc' } });
    const instalacaoId = `instalacao-${suffix}`;
    const tokenA = `ExponentPushToken[fixtureA${suffix.replaceAll('-', '')}]`;
    const tokenB = `ExponentPushToken[fixtureB${suffix.replaceAll('-', '')}]`;
    const processador = service({ enviar: jest.fn(), recibos: jest.fn() });
    await processador.registrar(aluno.id, instalacaoId, tokenA);
    const versaoA = (await prisma.pushDispositivo.findUniqueOrThrow({ where: { instalacaoId } })).versao;
    await processador.registrar(aluno.id, instalacaoId, tokenB);
    await processador.registrar(aluno.id, instalacaoId, tokenA);
    const associacaoAtual = await prisma.pushDispositivo.findUniqueOrThrow({ where: { instalacaoId } });
    expect(associacaoAtual.versao).not.toBe(versaoA);
    await prisma.pushTentativa.createMany({ data: eventos.map((evento, i) => ({
      eventoId: evento.id, instalacaoId, estado: 'aceito', ticketId: `ticket-${i}`, tokenHash: 'hash-sem-token', versaoDispositivo: versaoA,
      atualizadoEm: new Date(Date.now() - 16 * 60_000),
    })) });
    const ticketPagina2 = `ticket-100`;
    const recibos = jest.fn().mockImplementation(async (tickets: string[]) => tickets.includes(ticketPagina2)
      ? { [ticketPagina2]: { status: 'error' as const, code: 'DeviceNotRegistered' } }
      : {});

    await service({ enviar: jest.fn(), recibos }).processar();

    expect(recibos).toHaveBeenCalledTimes(2);
    expect(recibos.mock.calls[0][0]).toHaveLength(100);
    expect(recibos.mock.calls[1][0]).toEqual([ticketPagina2]);
    expect(await prisma.pushTentativa.count({ where: { estado: 'aceito', instalacaoId } })).toBe(100);
    expect(await prisma.pushTentativa.count({ where: { estado: 'dispositivo_invalido', ticketId: ticketPagina2 } })).toBe(1);
    await expect(prisma.pushDispositivo.findUniqueOrThrow({ where: { instalacaoId } })).resolves.toMatchObject({ token: tokenA, versao: associacaoAtual.versao });
  });

  it('reserva retries concorrentemente no PostgreSQL, aplica backoff e para após três tentativas', async () => {
    await criarEvento(null);
    const enviar = jest.fn().mockRejectedValue(new PushTransportError(true));
    const fake: PushTransport = { enviar, recibos: jest.fn().mockResolvedValue({}) };
    const processador = service(fake);

    const inicio = Date.now();
    await processador.processar();
    let tentativa = await prisma.pushTentativa.findFirstOrThrow();
    expect(tentativa).toMatchObject({ estado: 'retentar', tentativas: 1 });
    expect(tentativa.tentarApos!.getTime()).toBeGreaterThanOrEqual(inicio + 59_000);
    expect(tentativa.tentarApos!.getTime()).toBeLessThanOrEqual(inicio + 61_000);

    await prisma.pushTentativa.update({ where: { eventoId_instalacaoId: { eventoId: tentativa.eventoId, instalacaoId: tentativa.instalacaoId } }, data: { tentarApos: new Date(Date.now() - 1_000) } });
    type FindUniqueArgs = Parameters<typeof prisma.pushTentativa.findUnique>[0];
    type FindUniqueResult = Awaited<ReturnType<typeof prisma.pushTentativa.findUnique>>;
    const tentativaDelegate = prisma.pushTentativa as unknown as {
      findUnique: (args: FindUniqueArgs) => Promise<FindUniqueResult>;
    };
    const findUniqueOriginal = tentativaDelegate.findUnique.bind(tentativaDelegate);
    let leiturasDeRetry = 0;
    let liberarLeituras!: () => void;
    const duasLeituras = new Promise<void>((resolve) => { liberarLeituras = resolve; });
    tentativaDelegate.findUnique = async (args) => {
      const registro = await findUniqueOriginal(args);
      if (registro?.estado === 'retentar') {
        leiturasDeRetry += 1;
        if (leiturasDeRetry === 2) liberarLeituras();
        await duasLeituras;
      }
      return registro;
    };
    await Promise.all([processador.processar(), processador.processar()]);
    tentativaDelegate.findUnique = findUniqueOriginal;

    tentativa = await prisma.pushTentativa.findFirstOrThrow();
    expect(enviar).toHaveBeenCalledTimes(2);
    expect(tentativa).toMatchObject({ estado: 'retentar', tentativas: 2 });
    expect(tentativa.tentarApos!.getTime()).toBeGreaterThan(Date.now() + 119_000);

    await prisma.pushTentativa.update({ where: { eventoId_instalacaoId: { eventoId: tentativa.eventoId, instalacaoId: tentativa.instalacaoId } }, data: { tentarApos: new Date(Date.now() - 1_000) } });
    await processador.processar();
    tentativa = await prisma.pushTentativa.findFirstOrThrow();
    expect(enviar).toHaveBeenCalledTimes(3);
    expect(tentativa).toMatchObject({ estado: 'incerto', tentativas: 3 });
    await processador.processar();
    expect(enviar).toHaveBeenCalledTimes(3);
  });
});
