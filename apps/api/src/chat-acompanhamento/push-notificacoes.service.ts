import { createHash, randomUUID } from 'node:crypto';

import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

import { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import { PrismaService } from '../prisma/prisma.service';
import { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

export const PUSH_TRANSPORT = 'PUSH_TRANSPORT';
const TEXTO_NOTIFICACAO = 'Nova mensagem';
const TTL_SEGUNDOS = 60;
const TAMANHO_LOTE_EVENTOS = 50;
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export interface PushTicket { status: 'ok' | 'error'; ticketId?: string; code?: string }
export interface PushReceipt { status: 'ok' | 'error'; code?: string }
export interface PushTransport {
  enviar(token: string, conteudo: { body: string; data: { type: 'chat-message' }; ttl: number; channelId: 'chat-message' }): Promise<PushTicket>;
  recibos(ticketIds: string[]): Promise<Record<string, PushReceipt>>;
}

export class PushTransportError extends Error {
  constructor(readonly retryable: boolean) { super('Push transport failed'); }
}

@Injectable()
export class ExpoPushTransport implements PushTransport {
  async enviar(token: string, conteudo: { body: string; data: { type: 'chat-message' }; ttl: number; channelId: 'chat-message' }): Promise<PushTicket> {
    let response: Response;
    try {
      response = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ to: token, ...conteudo }), signal: AbortSignal.timeout(8000),
      });
    } catch { throw new PushTransportError(false); }
    if (!response.ok) throw new PushTransportError(response.status === 429 || response.status >= 500);
    const json = await response.json() as { data?: { status?: string; id?: string; message?: string; details?: { error?: string } } };
    const ticket = json.data;
    if (!ticket || ticket.status === 'error') return { status: 'error', code: ticket?.details?.error ?? ticket?.message };
    return { status: 'ok', ticketId: ticket.id };
  }

  async recibos(ticketIds: string[]): Promise<Record<string, PushReceipt>> {
    if (!ticketIds.length) return {};
    const response = await fetch('https://exp.host/--/api/v2/push/getReceipts', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ ids: ticketIds }), signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return {};
    const json = await response.json() as { data?: Record<string, { status?: string; details?: { error?: string } }> };
    return Object.fromEntries(Object.entries(json.data ?? {}).map(([id, receipt]) => [id, {
      status: receipt.status === 'ok' ? 'ok' : 'error', code: receipt.details?.error,
    }]));
  }
}

interface AlvoEntrega { eventoId: string; instalacaoId: string; destinatarioId: string }
interface ReservaEntrega { token: string; tokenHash: string; versaoDispositivo: string | null }

/** Só uma tentativa em `retentar`, já vencida e com menos de 3 tentativas, volta a ser enviada. */
function retentativaVencida(tentativa: { estado: string; tentarApos: Date | null; tentativas: number }) {
  return tentativa.estado === 'retentar' && !!tentativa.tentarApos && tentativa.tentarApos <= new Date() && tentativa.tentativas < 3;
}

@Injectable()
export class PushNotificacoesService implements OnModuleInit, OnModuleDestroy {
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly vinculos: VinculoAcompanhamentoPolicy,
    private readonly piloto: PilotoProfissionalService,
    @Inject(PUSH_TRANSPORT) private readonly transporte: PushTransport,
  ) {}

  onModuleInit() {
    if (process.env.CHAT_PUSH_ENABLED === 'true') {
      this.timer = setInterval(() => { void this.processar().catch(() => undefined); }, 5000);
      this.timer.unref?.();
    }
  }

  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async registrar(contaId: string, instalacaoId: string, token: string) {
    const expiraEm = new Date(Date.now() + 90 * 24 * 60 * 60_000);
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('push-device'), hashtext(${token})) IS NULL AS locked`;
      await tx.pushDispositivo.deleteMany({ where: { token, instalacaoId: { not: instalacaoId } } });
      await tx.pushDispositivo.upsert({
        where: { instalacaoId },
        create: { instalacaoId, contaId, token, expiraEm },
        update: { contaId, token, expiraEm, versao: randomUUID() },
      });
    }, { isolationLevel: 'ReadCommitted' });
  }

  async revogar(contaId: string, instalacaoId: string) {
    await this.prisma.pushDispositivo.deleteMany({ where: { contaId, instalacaoId } });
  }

  async processar() {
    if (process.env.CHAT_PUSH_ENABLED !== 'true') return;
    await this.prisma.pushTentativa.updateMany({
      where: { estado: 'enviando', atualizadoEm: { lte: new Date(Date.now() - 5 * 60_000) } },
      data: { estado: 'incerto' },
    });
    await this.processarRecibos();
    const desde = new Date(Date.now() - 15 * 60_000);
    let cursorId: string | undefined;
    while (true) {
      const eventos = await this.prisma.pushEvento.findMany({
        where: {
          criadoEm: { gte: desde },
          ...(cursorId ? { id: { gt: cursorId } } : {}),
        },
        include: { mensagem: true }, orderBy: { id: 'asc' }, take: TAMANHO_LOTE_EVENTOS,
      });
      if (!eventos.length) break;
      for (const evento of eventos) {
        cursorId = evento.id;
        if (evento.mensagem.removidaEm || !(await this.destinatarioPodeConsultar(evento.mensagem.vinculoId, evento.destinatarioId))) continue;
        const dispositivos = await this.prisma.pushDispositivo.findMany({
          where: { contaId: evento.destinatarioId, expiraEm: { gt: new Date() } }, take: 20,
        });
        for (const dispositivo of dispositivos) {
          await this.entregar(evento.id, evento.mensagem.id, evento.mensagem.vinculoId, evento.destinatarioId, dispositivo.instalacaoId);
        }
      }
      if (eventos.length < TAMANHO_LOTE_EVENTOS) break;
    }
  }

  private async destinatarioPodeConsultar(vinculoId: string, destinatarioId: string) {
    try {
      const vinculo = await this.prisma.vinculoAcompanhamento.findFirst({
        where: { id: vinculoId, encerradoEm: null }, select: { alunoId: true, personalId: true },
      });
      if (!vinculo || ![vinculo.alunoId, vinculo.personalId].includes(destinatarioId)) return false;
      if (vinculo.personalId === destinatarioId) {
        await this.prisma.$transaction((tx) => this.vinculos.exigirAcompanhamentoDoPersonal(tx, destinatarioId, vinculoId, 'consulta'));
        return true;
      }
      return true;
    } catch { return false; }
  }

  private async entregar(eventoId: string, mensagemId: string, vinculoId: string, destinatarioId: string, instalacaoId: string) {
    const alvo: AlvoEntrega = { eventoId, instalacaoId, destinatarioId };
    const reserva = await this.reservarTentativa(alvo);
    if (!reserva) return;
    try {
      if (!(await this.entregaAindaValida(alvo, reserva, mensagemId, vinculoId))) return;
      const ticket = await this.transporte.enviar(reserva.token, {
        body: TEXTO_NOTIFICACAO, data: { type: 'chat-message' }, ttl: TTL_SEGUNDOS, channelId: 'chat-message',
      });
      await this.registrarTicket(alvo, reserva, ticket);
    } catch (erro) {
      if (erro instanceof PushTransportError && erro.retryable) await this.agendarRetentativa(eventoId, instalacaoId);
      else await this.marcarIncerta(alvo);
    }
  }

  /**
   * Cria a tentativa (primeira vez) ou a move de `retentar` para `enviando` (retentativa vencida), gravando o hash e a versão
   * do dispositivo vigente. Devolve undefined quando não há o que enviar ou quando outro processo reservou antes.
   */
  private async reservarTentativa({ eventoId, instalacaoId, destinatarioId }: AlvoEntrega): Promise<ReservaEntrega | undefined> {
    const anterior = await this.prisma.pushTentativa.findUnique({ where: { eventoId_instalacaoId: { eventoId, instalacaoId } } });
    if (anterior && !retentativaVencida(anterior)) return undefined;

    const dispositivosAtuais = await this.prisma.pushDispositivo.findMany({
      where: { instalacaoId, contaId: destinatarioId, expiraEm: { gt: new Date() } }, take: 20,
    });
    const dispositivo = dispositivosAtuais.find((item) => item.instalacaoId === instalacaoId);
    if (!dispositivo) return undefined;
    const reserva: ReservaEntrega = { token: dispositivo.token, tokenHash: hashToken(dispositivo.token), versaoDispositivo: dispositivo.versao };
    const { tokenHash, versaoDispositivo } = reserva;

    const gravadas = anterior
      ? await this.prisma.pushTentativa.updateMany({
        where: { eventoId, instalacaoId, estado: 'retentar', tentarApos: { lte: new Date() }, tentativas: { lt: 3 } },
        data: { estado: 'enviando', tentarApos: null, tentativas: { increment: 1 }, tokenHash, versaoDispositivo },
      })
      : await this.prisma.pushTentativa.createMany({
        data: { eventoId, instalacaoId, estado: 'enviando', tokenHash, versaoDispositivo }, skipDuplicates: true,
      });
    return gravadas.count === 1 ? reserva : undefined;
  }

  /**
   * Revalida depois da reserva: a mensagem segue vigente, o destinatário ainda consulta o vínculo e a instalação continua
   * associada ao mesmo token. Quando não, já deixa a tentativa no estado certo e devolve false.
   */
  private async entregaAindaValida(alvo: AlvoEntrega, { token, tokenHash }: ReservaEntrega, mensagemId: string, vinculoId: string) {
    const { eventoId, instalacaoId, destinatarioId } = alvo;
    const mensagemVigente = await this.prisma.mensagemAcompanhamento.findFirst({ where: { id: mensagemId, removidaEm: null }, select: { id: true } });
    if (!mensagemVigente || !(await this.destinatarioPodeConsultar(vinculoId, destinatarioId))) {
      await this.marcarIncerta(alvo);
      return false;
    }
    const associacoesVigentes = await this.prisma.pushDispositivo.findMany({
      where: { instalacaoId, contaId: destinatarioId, token, expiraEm: { gt: new Date() } }, take: 20,
    });
    if (associacoesVigentes.some((item) => item.instalacaoId === instalacaoId && item.token === token)) return true;
    await this.prisma.pushTentativa.updateMany({
      where: { eventoId, instalacaoId, estado: 'enviando', tokenHash },
      data: { estado: 'retentar', tentarApos: new Date(Date.now() + 60_000) },
    });
    return false;
  }

  private async registrarTicket(alvo: AlvoEntrega, { versaoDispositivo }: ReservaEntrega, ticket: PushTicket) {
    const { eventoId, instalacaoId, destinatarioId } = alvo;
    const chave = { eventoId_instalacaoId: { eventoId, instalacaoId } };
    if (ticket.status === 'ok' && ticket.ticketId) {
      await this.prisma.pushTentativa.update({ where: chave, data: { estado: 'aceito', ticketId: ticket.ticketId } });
    } else if (ticket.code === 'DeviceNotRegistered') {
      await this.prisma.pushTentativa.update({ where: chave, data: { estado: 'dispositivo_invalido' } });
      await this.invalidarDispositivoSeVersao(instalacaoId, destinatarioId, versaoDispositivo);
    } else if (ticket.code === 'MessageRateExceeded' || ticket.code === 'ExpoServerError') {
      await this.agendarRetentativa(eventoId, instalacaoId);
    } else await this.marcarIncerta(alvo);
  }

  private async marcarIncerta({ eventoId, instalacaoId }: AlvoEntrega) {
    await this.prisma.pushTentativa.update({ where: { eventoId_instalacaoId: { eventoId, instalacaoId } }, data: { estado: 'incerto' } });
  }

  private async invalidarDispositivoSeVersao(instalacaoId: string, contaId: string, versaoDispositivo: string | null) {
    if (!versaoDispositivo) return;
    await this.prisma.pushDispositivo.deleteMany({ where: { instalacaoId, contaId, versao: versaoDispositivo } });
  }

  private async agendarRetentativa(eventoId: string, instalacaoId: string) {
    const tentativa = await this.prisma.pushTentativa.findUniqueOrThrow({ where: { eventoId_instalacaoId: { eventoId, instalacaoId } } });
    await this.prisma.pushTentativa.update({
      where: { eventoId_instalacaoId: { eventoId, instalacaoId } },
      data: { estado: tentativa.tentativas < 3 ? 'retentar' : 'incerto', tentarApos: new Date(Date.now() + tentativa.tentativas * 60_000) },
    });
  }

  private async processarRecibos() {
    let cursor: { eventoId: string; instalacaoId: string } | undefined;
    while (true) {
      const aceitos = await this.prisma.pushTentativa.findMany({
        where: {
          estado: 'aceito', ticketId: { not: null }, atualizadoEm: { lte: new Date(Date.now() - 15 * 60_000) },
          ...(cursor ? { OR: [
            { eventoId: { gt: cursor.eventoId } },
            { eventoId: cursor.eventoId, instalacaoId: { gt: cursor.instalacaoId } },
          ] } : {}),
        },
        orderBy: [{ eventoId: 'asc' }, { instalacaoId: 'asc' }], take: 100,
        select: { eventoId: true, instalacaoId: true, ticketId: true, tokenHash: true, versaoDispositivo: true, evento: { select: { destinatarioId: true } } },
      });
      if (!aceitos.length) break;
      cursor = { eventoId: aceitos[aceitos.length - 1].eventoId, instalacaoId: aceitos[aceitos.length - 1].instalacaoId };
      let recibos: Record<string, PushReceipt>;
      try { recibos = await this.transporte.recibos(aceitos.flatMap((item) => item.ticketId ? [item.ticketId] : [])); }
      catch { continue; }
      for (const item of aceitos) {
        const recibo = item.ticketId ? recibos[item.ticketId] : undefined;
        if (!recibo) continue;
        if (recibo.code === 'DeviceNotRegistered') {
          await this.invalidarDispositivoSeVersao(item.instalacaoId, item.evento.destinatarioId, item.versaoDispositivo);
        }
        await this.prisma.pushTentativa.update({
          where: { eventoId_instalacaoId: { eventoId: item.eventoId, instalacaoId: item.instalacaoId } },
          data: { estado: recibo.status === 'ok' ? 'confirmado' : recibo.code === 'DeviceNotRegistered' ? 'dispositivo_invalido' : 'incerto' },
        });
      }
      if (aceitos.length < 100) break;
    }
  }
}
