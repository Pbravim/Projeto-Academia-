import type { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { ExpoPushTransport, PushNotificacoesService, type PushTransport,PushTransportError } from './push-notificacoes.service';

describe('Push genérico do chat', () => {
  const oldFlag = process.env.CHAT_PUSH_ENABLED;

  afterEach(() => {
    jest.restoreAllMocks();
    if (oldFlag === undefined) delete process.env.CHAT_PUSH_ENABLED;
    else process.env.CHAT_PUSH_ENABLED = oldFlag;
  });

  it('serializa somente o payload genérico para o transporte Expo e lê recibos', async () => {
    const resposta = (data: unknown) => ({ ok: true, status: 200, json: async () => data }) as Response;
    const enviar = jest.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(resposta({ data: { status: 'ok', id: 'ticket-fixture' } }))
      .mockResolvedValueOnce(resposta({ data: { 'ticket-fixture': { status: 'ok' } } }));
    const transporte = new ExpoPushTransport();
    const conteudo = { body: 'Nova mensagem', data: { type: 'chat-message' as const }, ttl: 60, channelId: 'chat-message' as const };

    await expect(transporte.enviar('ExponentPushToken[fixtureInventada123]', conteudo))
      .resolves.toEqual({ status: 'ok', ticketId: 'ticket-fixture' });
    expect(JSON.parse(String(enviar.mock.calls[0][1]?.body))).toEqual({
      to: 'ExponentPushToken[fixtureInventada123]', ...conteudo,
    });
    await expect(transporte.recibos(['ticket-fixture'])).resolves.toEqual({ 'ticket-fixture': { status: 'ok', code: undefined } });
    await expect(transporte.recibos([])).resolves.toEqual({});
    expect(enviar).toHaveBeenCalledTimes(2);
  });

  it('retenta falhas explícitas temporárias e marca falhas ambíguas sem reenvio', async () => {
    const resposta = (status: number) => ({ ok: false, status, json: async () => ({}) }) as Response;
    const enviar = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(resposta(503)).mockRejectedValueOnce(new Error('timeout fixture'));
    const transporte = new ExpoPushTransport();
    const conteudo = { body: 'Nova mensagem', data: { type: 'chat-message' as const }, ttl: 60, channelId: 'chat-message' as const };

    await expect(transporte.enviar('ExponentPushToken[fixtureInventada123]', conteudo))
      .rejects.toMatchObject({ retryable: true });
    await expect(transporte.enviar('ExponentPushToken[fixtureInventada123]', conteudo))
      .rejects.toMatchObject({ retryable: false });
  });

  it('registra instalação sob conta atual e revoga apenas pelo titular autenticado', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ locked: false }]),
      pushDispositivo: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }), upsert: jest.fn().mockResolvedValue({}) },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)), pushDispositivo: { deleteMany: jest.fn() } };
    const service = new PushNotificacoesService(
      prisma as unknown as PrismaService, {} as VinculoAcompanhamentoPolicy, {} as PilotoProfissionalService,
      { enviar: jest.fn(), recibos: jest.fn() },
    );
    const instante = Date.now();

    await service.registrar('conta-B-fake', 'instalacao-fake', 'ExponentPushToken[fixtureInventada123]');
    expect(tx.pushDispositivo.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { instalacaoId: 'instalacao-fake' },
      create: expect.objectContaining({ contaId: 'conta-B-fake', token: 'ExponentPushToken[fixtureInventada123]' }),
      update: { contaId: 'conta-B-fake', token: 'ExponentPushToken[fixtureInventada123]', expiraEm: expect.any(Date), versao: expect.any(String) },
    }));
    const expiraEm = tx.pushDispositivo.upsert.mock.calls[0][0].create.expiraEm as Date;
    expect(expiraEm.getTime()).toBeGreaterThanOrEqual(instante + 90 * 24 * 60 * 60_000);

    await service.revogar('conta-A-fake', 'instalacao-fake');
    expect(prisma.pushDispositivo.deleteMany).toHaveBeenCalledWith({ where: { contaId: 'conta-A-fake', instalacaoId: 'instalacao-fake' } });
  });

  it('só inicia o processador quando o recurso está habilitado e encerra o timer', () => {
    const timer = { unref: jest.fn() } as unknown as ReturnType<typeof setInterval>;
    const setTimer = jest.spyOn(globalThis, 'setInterval').mockReturnValue(timer);
    const limparTimer = jest.spyOn(globalThis, 'clearInterval').mockImplementation(() => undefined);
    const service = new PushNotificacoesService(
      {} as PrismaService, {} as VinculoAcompanhamentoPolicy, {} as PilotoProfissionalService,
      { enviar: jest.fn(), recibos: jest.fn() },
    );
    process.env.CHAT_PUSH_ENABLED = 'false';
    service.onModuleInit();
    expect(setTimer).not.toHaveBeenCalled();

    process.env.CHAT_PUSH_ENABLED = 'true';
    service.onModuleInit();
    expect(setTimer).toHaveBeenCalledWith(expect.any(Function), 5000);
    expect(timer.unref).toHaveBeenCalledTimes(1);
    service.onModuleDestroy();
    expect(limparTimer).toHaveBeenCalledWith(timer);
  });

  it('envia apenas texto e discriminador genéricos por instalação, sem IDs ou conteúdo da mensagem', async () => {
    process.env.CHAT_PUSH_ENABLED = 'true';
    const evento = { id: 'evento-fake-1', destinatarioId: 'conta-destino-fake', mensagem: {
      id: 'mensagem-fake-1', vinculoId: 'vinculo-fake-1', removidaEm: null,
    } };
    const tokenFake = 'ExponentPushToken[fixtureInventada123]';
    const prisma = {
      pushTentativa: {
        findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn().mockResolvedValue(null), updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        createMany: jest.fn().mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 }), update: jest.fn().mockResolvedValue({}),
      },
      pushEvento: { findMany: jest.fn().mockResolvedValue([evento]) },
      pushDispositivo: { findMany: jest.fn().mockResolvedValue([{ instalacaoId: 'instalacao-fake', token: tokenFake }]), deleteMany: jest.fn() },
      mensagemAcompanhamento: { findFirst: jest.fn().mockResolvedValue({ id: 'mensagem-fake-1' }) },
      vinculoAcompanhamento: { findFirst: jest.fn().mockResolvedValue({ alunoId: 'conta-destino-fake', personalId: 'outra-conta-fake' }) },
    };
    const enviar = jest.fn().mockResolvedValue({ status: 'ok', ticketId: 'ticket-fake' });
    const transporte: PushTransport = { enviar, recibos: jest.fn().mockResolvedValue({}) };
    const service = new PushNotificacoesService(
      prisma as unknown as PrismaService,
      {} as VinculoAcompanhamentoPolicy,
      {} as PilotoProfissionalService,
      transporte,
    );

    await Promise.all([service.processar(), service.processar()]);

    expect(enviar).toHaveBeenCalledTimes(1);
    expect(enviar).toHaveBeenCalledWith(tokenFake, {
      body: 'Nova mensagem', data: { type: 'chat-message' }, ttl: 60, channelId: 'chat-message',
    });
    const payload = JSON.stringify(enviar.mock.calls[0][1]);
    expect(payload).not.toContain('mensagem-fake-1');
    expect(payload).not.toContain('vinculo-fake-1');
    expect(payload).not.toContain('conta-destino-fake');
    expect(payload).not.toContain('fixtureInventada123');
    expect(prisma.pushTentativa.createMany).toHaveBeenCalledWith(expect.objectContaining({ skipDuplicates: true }));
  });

  it('ignora eventos cuja mensagem já foi removida antes da entrega', async () => {
    process.env.CHAT_PUSH_ENABLED = 'true';
    const prisma = {
      pushTentativa: { findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn() },
      pushEvento: { findMany: jest.fn().mockResolvedValue([{ id: 'evento', destinatarioId: 'conta', mensagem: { id: 'mensagem', vinculoId: 'vinculo', removidaEm: new Date() } }]) },
      pushDispositivo: { findMany: jest.fn() },
    };
    const enviar = jest.fn();
    const service = new PushNotificacoesService(
      prisma as unknown as PrismaService, {} as VinculoAcompanhamentoPolicy, {} as PilotoProfissionalService,
      { enviar, recibos: jest.fn() },
    );
    await service.processar();
    expect(enviar).not.toHaveBeenCalled();
    expect(prisma.pushDispositivo.findMany).not.toHaveBeenCalled();
  });

  it('nÃ£o entrega depois que o vÃ­nculo deixa de autorizar o destinatÃ¡rio', async () => {
    process.env.CHAT_PUSH_ENABLED = 'true';
    const prisma = {
      pushTentativa: { findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn() },
      pushEvento: { findMany: jest.fn().mockResolvedValue([{ id: 'evento', destinatarioId: 'conta-fake', mensagem: { id: 'mensagem', vinculoId: 'vinculo', removidaEm: null } }]) },
      pushDispositivo: { findMany: jest.fn() },
      vinculoAcompanhamento: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const enviar = jest.fn();
    const service = new PushNotificacoesService(
      prisma as unknown as PrismaService, {} as VinculoAcompanhamentoPolicy, {} as PilotoProfissionalService,
      { enviar, recibos: jest.fn() },
    );

    await service.processar();

    expect(prisma.vinculoAcompanhamento.findFirst).toHaveBeenCalledWith({
      where: { id: 'vinculo', encerradoEm: null }, select: { alunoId: true, personalId: true },
    });
    expect(prisma.pushDispositivo.findMany).not.toHaveBeenCalled();
    expect(enviar).not.toHaveBeenCalled();
  });

  it('guarda o ticket e consulta o recibo sem reenviar a mensagem', async () => {
    process.env.CHAT_PUSH_ENABLED = 'true';
    const evento = { id: 'evento-fake', destinatarioId: 'conta-fake', mensagem: {
      id: 'mensagem-fake', vinculoId: 'vinculo-fake', removidaEm: null,
    } };
    const tentativa = { eventoId: evento.id, instalacaoId: 'instalacao-fake', ticketId: 'ticket-fake' };
    const prisma = {
      pushTentativa: {
        findMany: jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([tentativa]),
        findUnique: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ estado: 'aceito' }),
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue({}), updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      pushEvento: { findMany: jest.fn().mockResolvedValue([evento]) },
      pushDispositivo: { findMany: jest.fn().mockResolvedValue([{ instalacaoId: tentativa.instalacaoId, token: 'ExponentPushToken[fixtureInventada123]' }]) },
      mensagemAcompanhamento: { findFirst: jest.fn().mockResolvedValue({ id: evento.mensagem.id }) },
      vinculoAcompanhamento: { findFirst: jest.fn().mockResolvedValue({ alunoId: evento.destinatarioId, personalId: 'personal-fake' }) },
    };
    const enviar = jest.fn().mockResolvedValue({ status: 'ok', ticketId: tentativa.ticketId });
    const recibos = jest.fn().mockResolvedValue({ [tentativa.ticketId]: { status: 'ok' } });
    const service = new PushNotificacoesService(
      prisma as unknown as PrismaService, {} as VinculoAcompanhamentoPolicy, {} as PilotoProfissionalService,
      { enviar, recibos },
    );

    await service.processar();
    await service.processar();

    expect(enviar).toHaveBeenCalledTimes(1);
    expect(recibos).toHaveBeenCalledWith([tentativa.ticketId]);
    expect(prisma.pushTentativa.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { eventoId_instalacaoId: { eventoId: tentativa.eventoId, instalacaoId: tentativa.instalacaoId } },
      data: { estado: 'confirmado' },
    }));
  });

  it('avança recibos ausentes além do lote de 100 e confirma apenas o posterior respondido', async () => {
    process.env.CHAT_PUSH_ENABLED = 'true';
    const aceitos = Array.from({ length: 100 }, (_, i) => ({
      eventoId: `evento-${String(i).padStart(3, '0')}`, instalacaoId: 'instalacao', ticketId: `ticket-${i}`,
      evento: { destinatarioId: 'conta' },
    }));
    const posterior = { eventoId: 'evento-100', instalacaoId: 'instalacao', ticketId: 'ticket-100', evento: { destinatarioId: 'conta' } };
    const findMany = jest.fn().mockResolvedValueOnce(aceitos).mockResolvedValueOnce([posterior]).mockResolvedValueOnce([]);
    const update = jest.fn();
    const recibos = jest.fn().mockResolvedValueOnce({}).mockResolvedValueOnce({ 'ticket-100': { status: 'ok' } });
    const prisma = {
      pushTentativa: { findMany, update, updateMany: jest.fn() },
      pushEvento: { findMany: jest.fn().mockResolvedValue([]) },
      pushDispositivo: { findMany: jest.fn() },
    };
    const service = new PushNotificacoesService(
      prisma as unknown as PrismaService, {} as VinculoAcompanhamentoPolicy, {} as PilotoProfissionalService,
      { enviar: jest.fn(), recibos },
    );

    await service.processar();

    expect(recibos).toHaveBeenNthCalledWith(1, aceitos.map((item) => item.ticketId));
    expect(recibos).toHaveBeenNthCalledWith(2, ['ticket-100']);
    expect(findMany).toHaveBeenCalledTimes(2);
    expect(findMany.mock.calls[1][0].where.OR).toEqual([
      { eventoId: { gt: aceitos[99].eventoId } },
      { eventoId: aceitos[99].eventoId, instalacaoId: { gt: aceitos[99].instalacaoId } },
    ]);
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      where: { eventoId_instalacaoId: { eventoId: posterior.eventoId, instalacaoId: posterior.instalacaoId } },
      data: { estado: 'confirmado' },
    }));
  });

  it('invalida tokens que retornam DeviceNotRegistered', async () => {
    process.env.CHAT_PUSH_ENABLED = 'true';
    const evento = { id: 'evento-fake', destinatarioId: 'conta-fake', mensagem: {
      id: 'mensagem-fake', vinculoId: 'vinculo-fake', removidaEm: null,
    } };
    const dispositivo = { instalacaoId: 'instalacao-fake', token: 'ExponentPushToken[fixtureInventada123]', versao: 'versao-fixture' };
    const prisma = {
      pushTentativa: {
        findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn().mockResolvedValueOnce(null).mockResolvedValue({ estado: 'incerto' }),
        createMany: jest.fn().mockResolvedValue({ count: 1 }), update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      pushEvento: { findMany: jest.fn().mockResolvedValue([evento]) },
      pushDispositivo: { findMany: jest.fn().mockResolvedValue([dispositivo]), deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      mensagemAcompanhamento: { findFirst: jest.fn().mockResolvedValue({ id: evento.mensagem.id }) },
      vinculoAcompanhamento: { findFirst: jest.fn().mockResolvedValue({ alunoId: evento.destinatarioId, personalId: 'personal-fake' }) },
    };
    const transporte: PushTransport = {
      enviar: jest.fn().mockResolvedValue({ status: 'error', code: 'DeviceNotRegistered' }),
      recibos: jest.fn().mockResolvedValue({}),
    };
    const service = new PushNotificacoesService(
      prisma as unknown as PrismaService, {} as VinculoAcompanhamentoPolicy, {} as PilotoProfissionalService, transporte,
    );

    await service.processar();

    expect(transporte.enviar).toHaveBeenCalledTimes(1);
    expect(prisma.pushDispositivo.deleteMany).toHaveBeenCalledWith({
      where: { instalacaoId: dispositivo.instalacaoId, contaId: evento.destinatarioId, versao: dispositivo.versao },
    });
    expect(prisma.pushTentativa.update).toHaveBeenCalledWith(expect.objectContaining({ data: { estado: 'dispositivo_invalido' } }));
  });

  it('marca falha ambígua como incerta e não reenvia automaticamente', async () => {
    process.env.CHAT_PUSH_ENABLED = 'true';
    const evento = { id: 'evento-fake', destinatarioId: 'conta-fake', mensagem: {
      id: 'mensagem-fake', vinculoId: 'vinculo-fake', removidaEm: null,
    } };
    const dispositivo = { instalacaoId: 'instalacao-fake', token: 'ExponentPushToken[fixtureInventada123]' };
    const prisma = {
      pushTentativa: {
        findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn().mockResolvedValueOnce(null).mockResolvedValue({ estado: 'incerto' }),
        createMany: jest.fn().mockResolvedValue({ count: 1 }), update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      pushEvento: { findMany: jest.fn().mockResolvedValue([evento]) },
      pushDispositivo: { findMany: jest.fn().mockResolvedValue([dispositivo]) },
      mensagemAcompanhamento: { findFirst: jest.fn().mockResolvedValue({ id: evento.mensagem.id }) },
      vinculoAcompanhamento: { findFirst: jest.fn().mockResolvedValue({ alunoId: evento.destinatarioId, personalId: 'personal-fake' }) },
    };
    const enviar = jest.fn().mockRejectedValue(new PushTransportError(false));
    const service = new PushNotificacoesService(
      prisma as unknown as PrismaService, {} as VinculoAcompanhamentoPolicy, {} as PilotoProfissionalService,
      { enviar, recibos: jest.fn().mockResolvedValue({}) },
    );

    await service.processar();
    expect(prisma.pushTentativa.update).toHaveBeenCalledWith(expect.objectContaining({ data: { estado: 'incerto' } }));
    await service.processar();
    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it('não repete evento rejeitado por credencial do gateway', async () => {
    process.env.CHAT_PUSH_ENABLED = 'true';
    const evento = { id: 'evento-fake', destinatarioId: 'conta-fake', mensagem: {
      id: 'mensagem-fake', vinculoId: 'vinculo-fake', removidaEm: null,
    } };
    const dispositivo = { instalacaoId: 'instalacao-fake', token: 'ExponentPushToken[fixtureInventada123]' };
    const prisma = {
      pushTentativa: {
        findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn().mockResolvedValueOnce(null).mockResolvedValue({ estado: 'incerto' }),
        createMany: jest.fn().mockResolvedValue({ count: 1 }), update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      pushEvento: { findMany: jest.fn().mockResolvedValue([evento]) },
      pushDispositivo: { findMany: jest.fn().mockResolvedValue([dispositivo]) },
      mensagemAcompanhamento: { findFirst: jest.fn().mockResolvedValue({ id: evento.mensagem.id }) },
      vinculoAcompanhamento: { findFirst: jest.fn().mockResolvedValue({ alunoId: evento.destinatarioId, personalId: 'personal-fake' }) },
    };
    const enviar = jest.fn().mockResolvedValue({ status: 'error', code: 'InvalidCredentials' });
    const service = new PushNotificacoesService(
      prisma as unknown as PrismaService, {} as VinculoAcompanhamentoPolicy, {} as PilotoProfissionalService,
      { enviar, recibos: jest.fn().mockResolvedValue({}) },
    );

    await service.processar();
    await service.processar();

    expect(enviar).toHaveBeenCalledTimes(1);
    expect(prisma.pushTentativa.update).toHaveBeenCalledWith(expect.objectContaining({ data: { estado: 'incerto' } }));
  });

  it('confirma a permissão de consulta quando o destinatário do evento é o personal', async () => {
    process.env.CHAT_PUSH_ENABLED = 'true';
    const evento = { id: 'evento-fake', destinatarioId: 'personal-fake', mensagem: {
      id: 'mensagem-fake', vinculoId: 'vinculo-fake', removidaEm: null,
    } };
    const prisma = {
      $transaction: jest.fn((callback) => callback({})),
      pushTentativa: {
        findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn().mockResolvedValue(null),
        createMany: jest.fn().mockResolvedValue({ count: 1 }), update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      pushEvento: { findMany: jest.fn().mockResolvedValue([evento]) },
      pushDispositivo: { findMany: jest.fn().mockResolvedValue([{ instalacaoId: 'instalacao-fake', token: 'ExponentPushToken[fixtureInventada123]' }]) },
      mensagemAcompanhamento: { findFirst: jest.fn().mockResolvedValue({ id: evento.mensagem.id }) },
      vinculoAcompanhamento: { findFirst: jest.fn().mockResolvedValue({ alunoId: 'aluno-fake', personalId: evento.destinatarioId }) },
    };
    const exigirConsulta = jest.fn().mockResolvedValue({});
    const enviar = jest.fn().mockResolvedValue({ status: 'ok', ticketId: 'ticket-fake' });
    const service = new PushNotificacoesService(
      prisma as unknown as PrismaService, { exigirAcompanhamentoDoPersonal: exigirConsulta } as unknown as VinculoAcompanhamentoPolicy,
      {} as PilotoProfissionalService, { enviar, recibos: jest.fn().mockResolvedValue({}) },
    );

    await service.processar();

    expect(exigirConsulta).toHaveBeenCalledWith({}, evento.destinatarioId, evento.mensagem.vinculoId, 'consulta');
    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it('avança por páginas de 50 eventos e não repete a primeira página', async () => {
    process.env.CHAT_PUSH_ENABLED = 'true';
    const instante = new Date();
    const pagina1 = Array.from({ length: 50 }, (_, i) => ({
      id: `evento-${String(i).padStart(3, '0')}`, criadoEm: instante, destinatarioId: 'conta',
      mensagem: { id: `mensagem-${i}`, vinculoId: 'vinculo', removidaEm: instante },
    }));
    const pagina2 = [{
      id: 'evento-050', criadoEm: instante, destinatarioId: 'conta',
      mensagem: { id: 'mensagem-50', vinculoId: 'vinculo', removidaEm: instante },
    }];
    const findManyEventos = jest.fn().mockResolvedValueOnce(pagina1).mockResolvedValueOnce(pagina2);
    const prisma = {
      pushTentativa: { findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn() },
      pushEvento: { findMany: findManyEventos },
      pushDispositivo: { findMany: jest.fn() },
    };
    const service = new PushNotificacoesService(
      prisma as unknown as PrismaService, {} as VinculoAcompanhamentoPolicy, {} as PilotoProfissionalService,
      { enviar: jest.fn(), recibos: jest.fn() },
    );

    await service.processar();

    expect(findManyEventos).toHaveBeenCalledTimes(2);
    expect(findManyEventos.mock.calls[0][0].take).toBe(50);
    expect(findManyEventos.mock.calls[1][0].where.id).toEqual({ gt: pagina1[49].id });
    expect(prisma.pushDispositivo.findMany).not.toHaveBeenCalled();
  });

  it('usa a associação atual antes do envio quando a listagem inicial ficou obsoleta', async () => {
    process.env.CHAT_PUSH_ENABLED = 'true';
    const evento = { id: 'evento', criadoEm: new Date(), destinatarioId: 'conta', mensagem: {
      id: 'mensagem', vinculoId: 'vinculo', removidaEm: null,
    } };
    const tokenA = 'ExponentPushToken[fixtureTokenA123]';
    const tokenB = 'ExponentPushToken[fixtureTokenB123]';
    const findDispositivos = jest.fn()
      .mockResolvedValueOnce([{ instalacaoId: 'instalacao', token: tokenA }])
      .mockResolvedValueOnce([{ instalacaoId: 'instalacao', token: tokenB }])
      .mockResolvedValueOnce([{ instalacaoId: 'instalacao', token: tokenB }]);
    const prisma = {
      pushTentativa: { findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn().mockResolvedValue(null), createMany: jest.fn().mockResolvedValue({ count: 1 }), update: jest.fn(), updateMany: jest.fn() },
      pushEvento: { findMany: jest.fn().mockResolvedValue([evento]) },
      pushDispositivo: { findMany: findDispositivos },
      mensagemAcompanhamento: { findFirst: jest.fn().mockResolvedValue({ id: evento.mensagem.id }) },
      vinculoAcompanhamento: { findFirst: jest.fn().mockResolvedValue({ alunoId: evento.destinatarioId, personalId: 'personal' }) },
    };
    const enviar = jest.fn().mockResolvedValue({ status: 'ok', ticketId: 'ticket' });
    const service = new PushNotificacoesService(
      prisma as unknown as PrismaService, {} as VinculoAcompanhamentoPolicy, {} as PilotoProfissionalService,
      { enviar, recibos: jest.fn() },
    );

    await service.processar();

    expect(enviar).toHaveBeenCalledWith(tokenB, expect.any(Object));
    expect(prisma.pushTentativa.createMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tokenHash: expect.any(String) }),
    }));
  });

  it('não apaga o token B por recibo atrasado de DeviceNotRegistered do token A', async () => {
    process.env.CHAT_PUSH_ENABLED = 'true';
    const tokenB = 'ExponentPushToken[fixtureTokenB123]';
    const tentativa = {
      eventoId: 'evento', instalacaoId: 'instalacao', ticketId: 'ticket-antigo',
      tokenHash: 'hash-do-token-a', versaoDispositivo: 'versao-a', evento: { destinatarioId: 'conta-antiga' },
    };
    const prisma = {
      pushTentativa: {
        findMany: jest.fn().mockResolvedValueOnce([tentativa]).mockResolvedValueOnce([]),
        update: jest.fn().mockResolvedValue({}), updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      pushEvento: { findMany: jest.fn().mockResolvedValue([]) },
      pushDispositivo: { findMany: jest.fn().mockResolvedValue([{ instalacaoId: 'instalacao', contaId: 'conta-nova', token: tokenB }]), deleteMany: jest.fn() },
    };
    const service = new PushNotificacoesService(
      prisma as unknown as PrismaService, {} as VinculoAcompanhamentoPolicy, {} as PilotoProfissionalService,
      { enviar: jest.fn(), recibos: jest.fn().mockResolvedValue({ 'ticket-antigo': { status: 'error', code: 'DeviceNotRegistered' } }) },
    );

    await service.processar();

    expect(prisma.pushDispositivo.deleteMany).toHaveBeenCalledWith({
      where: { instalacaoId: 'instalacao', contaId: 'conta-antiga', versao: 'versao-a' },
    });
    expect(prisma.pushTentativa.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { estado: 'dispositivo_invalido' },
    }));
  });

  it('não apaga um token rotacionado depois de enviar o token A', async () => {
    process.env.CHAT_PUSH_ENABLED = 'true';
    const evento = { id: 'evento', criadoEm: new Date(), destinatarioId: 'conta', mensagem: {
      id: 'mensagem', vinculoId: 'vinculo', removidaEm: null,
    } };
    const dispositivoA = { instalacaoId: 'instalacao', contaId: 'conta', token: 'ExponentPushToken[fixtureTokenA123]', versao: 'versao-a' };
    const dispositivoB = { instalacaoId: 'instalacao', contaId: 'conta', token: 'ExponentPushToken[fixtureTokenB123]', versao: 'versao-b' };
    const findDispositivos = jest.fn()
      .mockResolvedValueOnce([dispositivoA])
      .mockResolvedValueOnce([dispositivoA])
      .mockResolvedValueOnce([dispositivoA])
      .mockResolvedValueOnce([dispositivoB]);
    const prisma = {
      pushTentativa: {
        findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn().mockResolvedValue(null),
        createMany: jest.fn().mockResolvedValue({ count: 1 }), update: jest.fn().mockResolvedValue({}), updateMany: jest.fn(),
      },
      pushEvento: { findMany: jest.fn().mockResolvedValue([evento]) },
      pushDispositivo: { findMany: findDispositivos, deleteMany: jest.fn() },
      mensagemAcompanhamento: { findFirst: jest.fn().mockResolvedValue({ id: evento.mensagem.id }) },
      vinculoAcompanhamento: { findFirst: jest.fn().mockResolvedValue({ alunoId: evento.destinatarioId, personalId: 'personal' }) },
    };
    const enviar = jest.fn().mockResolvedValue({ status: 'error', code: 'DeviceNotRegistered' });
    const service = new PushNotificacoesService(
      prisma as unknown as PrismaService, {} as VinculoAcompanhamentoPolicy, {} as PilotoProfissionalService,
      { enviar, recibos: jest.fn().mockResolvedValue({}) },
    );

    await service.processar();

    expect(enviar).toHaveBeenCalledWith(dispositivoA.token, expect.any(Object));
    expect(prisma.pushDispositivo.deleteMany).toHaveBeenCalledWith({
      where: { instalacaoId: 'instalacao', contaId: 'conta', versao: 'versao-a' },
    });
  });
});
