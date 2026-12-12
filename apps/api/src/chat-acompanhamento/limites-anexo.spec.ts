import { randomUUID } from 'node:crypto';
import http = require('node:http');
import type { AddressInfo } from 'node:net';

import { type ExecutionContext, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import request = require('supertest');

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { TransferenciasBinariasModule } from '../transferencias-binarias/transferencias-binarias.module';

import { ChatAcompanhamentoController } from './chat-acompanhamento.controller';
import { ChatAcompanhamentoModule } from './chat-acompanhamento.module';
import { ChatAcompanhamentoService } from './chat-acompanhamento.service';
import {
  ANEXOS_SIMULTANEOS, anexosSimultaneosDoAmbiente, LIMITE_DOWNLOADS_ANEXO_POR_MINUTO, LIMITE_ENVIOS_ANEXO_POR_MINUTO, SemaforoAnexos,
} from './limites-anexo';
import { PushNotificacoesService } from './push-notificacoes.service';

const vinculo = randomUUID();
const mensagemId = randomUUID();
const rotaEnvio = `/chat-acompanhamento/aluno/${vinculo}/anexos`;
const rotaDownload = `/chat-acompanhamento/aluno/${vinculo}/mensagens/${mensagemId}/anexo`;
const pdf = Buffer.from('%PDF-1.4\n%xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\nstartxref\n0\n%%EOF\n', 'latin1');
const CAPACIDADE = 2;

async function esperar(condicao: () => boolean, limiteMs = 3000) {
  const inicio = Date.now();
  while (!condicao()) {
    if (Date.now() - inicio > limiteMs) throw new Error('Condição não atingida a tempo.');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe('Limites de anexos do chat', () => {
  let app: INestApplication;
  let semaforo: SemaforoAnexos;
  const service = {
    enviarAnexo: jest.fn(async (): Promise<{ id: string }> => ({ id: mensagemId })),
    abrirAnexo: jest.fn(async () => ({ tipo: 'application/pdf', tamanho: pdf.length, conteudo: pdf })),
  };
  /** Faz o próximo envio ficar "gravando" até a função devolvida ser chamada. */
  const envioLento = () => {
    let concluir: (() => void) | undefined;
    service.enviarAnexo.mockImplementationOnce(() => new Promise((resolve) => { concluir = () => resolve({ id: mensagemId }); }));
    return () => concluir?.();
  };

  const enviar = (conta: string) => request(app.getHttpServer()).post(rotaEnvio).set('x-conta', conta)
    .field('tentativaId', randomUUID()).attach('arquivo', pdf, { filename: 'a.pdf', contentType: 'application/pdf' });
  const baixar = (conta: string) => request(app.getHttpServer()).get(rotaDownload).set('x-conta', conta);

  beforeEach(async () => {
    const modulo = await Test.createTestingModule({
      // Mesmas opções globais do AuthModule; os limites testados ficam nas rotas.
      imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 30 }])],
      controllers: [ChatAcompanhamentoController],
      providers: [
        { provide: ChatAcompanhamentoService, useValue: service },
        { provide: PushNotificacoesService, useValue: {} },
        SemaforoAnexos,
        { provide: ANEXOS_SIMULTANEOS, useValue: CAPACIDADE },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (ctx: ExecutionContext) => {
          const req = ctx.switchToHttp().getRequest();
          req.user = { id: req.headers['x-conta'] };
          return true;
        },
      })
      .compile();
    app = modulo.createNestApplication({ logger: false });
    await app.init();
    semaforo = app.get(SemaforoAnexos);
    jest.clearAllMocks();
  });

  afterEach(async () => {
    await app.close();
  });

  it('uma conta lenta ocupa só a própria vaga: o segundo pedido dela recebe 429 e as outras contas seguem', async () => {
    const concluir = envioLento();
    const lento = enviar('conta-a').then((resposta) => resposta);
    await esperar(() => service.enviarAnexo.mock.calls.length === 1);

    const recusado = await enviar('conta-a').expect(429);
    expect(recusado.headers['retry-after']).toBe('5');
    expect(recusado.body).toMatchObject({ code: 'ANEXO_EM_CURSO_NA_CONTA' });
    await baixar('conta-a').expect(429).expect('Retry-After', '5');
    expect(semaforo.ocupados).toBe(1);
    expect(service.enviarAnexo).toHaveBeenCalledTimes(1);
    expect(service.abrirAnexo).not.toHaveBeenCalled();

    await enviar('conta-b').expect(200);
    await baixar('conta-c').expect(200).expect('Content-Type', 'application/pdf');

    concluir();
    expect((await lento).status).toBe(200);
    await esperar(() => semaforo.ocupados === 0);
    expect(semaforo.emCursoDa('conta:conta-a')).toBe(0);
    await enviar('conta-a').expect(200);
  });

  it('responde 503 com Retry-After quando todas as vagas do processo estão ocupadas, sem chamar o serviço', async () => {
    const concluirA = envioLento();
    const lentoA = enviar('conta-a').then((r) => r);
    await esperar(() => service.enviarAnexo.mock.calls.length === 1);
    const concluirB = envioLento();
    const lentoB = enviar('conta-b').then((r) => r);
    await esperar(() => service.enviarAnexo.mock.calls.length === CAPACIDADE);

    const recusado = await enviar('conta-c').expect(503);
    expect(recusado.headers['retry-after']).toBe('5');
    expect(recusado.body).toMatchObject({ code: 'ANEXOS_OCUPADOS' });
    await baixar('conta-c').expect(503).expect('Retry-After', '5');
    expect(service.enviarAnexo).toHaveBeenCalledTimes(CAPACIDADE);
    expect(service.abrirAnexo).not.toHaveBeenCalled();
    expect(semaforo.emCursoDa('conta:conta-c')).toBe(0);

    concluirA();
    concluirB();
    expect((await Promise.all([lentoA, lentoB])).map((r) => r.status)).toEqual([200, 200]);
    await esperar(() => semaforo.ocupados === 0);
    await enviar('conta-c').expect(200);
    await baixar('conta-c').expect(200);
  });

  it('segura a vaga até o serviço terminar quando o cliente aborta depois de mandar o corpo', async () => {
    const concluir = envioLento();
    const abortado = enviar('conta-a');
    abortado.then(() => undefined, () => undefined);
    await esperar(() => service.enviarAnexo.mock.calls.length === 1);
    abortado.abort();
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(semaforo.ocupados).toBe(1);
    await enviar('conta-a').expect(429);

    concluir();
    await esperar(() => semaforo.ocupados === 0);
    await enviar('conta-a').expect(200);
  });

  it('libera a vaga quando o cliente aborta no meio do upload, antes de chegar ao serviço', async () => {
    const servidor = app.getHttpServer() as http.Server;
    await new Promise<void>((resolve) => servidor.listen(0, '127.0.0.1', resolve));
    const { port } = servidor.address() as AddressInfo;
    const pedido = http.request({
      host: '127.0.0.1', port, method: 'POST', path: rotaEnvio,
      headers: { 'x-conta': 'conta-a', 'content-type': 'multipart/form-data; boundary=fronteira', 'content-length': '5000000' },
    });
    pedido.on('error', () => undefined);
    pedido.write('--fronteira\r\nContent-Disposition: form-data; name="arquivo"; filename="a.pdf"\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.4\n');
    await esperar(() => semaforo.ocupados === 1);
    pedido.destroy();

    await esperar(() => semaforo.ocupados === 0);
    expect(semaforo.emCursoDa('conta:conta-a')).toBe(0);
    expect(service.enviarAnexo).not.toHaveBeenCalled();
  });

  it('libera a vaga também quando o pedido falha no multer ou no serviço', async () => {
    await request(app.getHttpServer()).post(rotaEnvio).set('x-conta', 'conta-a').field('tentativaId', 'x').field('extra', 'y')
      .attach('arquivo', pdf, { filename: 'a.pdf', contentType: 'application/pdf' }).expect(400);
    await esperar(() => semaforo.ocupados === 0);
    service.abrirAnexo.mockRejectedValueOnce(new Error('falha inventada'));
    await baixar('conta-a').expect(500);
    await esperar(() => semaforo.ocupados === 0);
    await enviar('conta-a').expect(200);
  });

  it(`responde 429 depois de ${LIMITE_ENVIOS_ANEXO_POR_MINUTO} envios da mesma conta no minuto, sem afetar outra conta`, async () => {
    for (let i = 0; i < LIMITE_ENVIOS_ANEXO_POR_MINUTO; i += 1) await enviar('conta-a').expect(200);
    const recusado = await enviar('conta-a').expect(429);
    expect(recusado.body).not.toMatchObject({ code: 'ANEXO_EM_CURSO_NA_CONTA' });
    expect(service.enviarAnexo).toHaveBeenCalledTimes(LIMITE_ENVIOS_ANEXO_POR_MINUTO);
    await enviar('conta-b').expect(200);
    await baixar('conta-a').expect(200);
  });

  it(`responde 429 depois de ${LIMITE_DOWNLOADS_ANEXO_POR_MINUTO} downloads da mesma conta no minuto`, async () => {
    for (let i = 0; i < LIMITE_DOWNLOADS_ANEXO_POR_MINUTO; i += 1) await baixar('conta-a').expect(200);
    await baixar('conta-a').expect(429);
    expect(service.abrirAnexo).toHaveBeenCalledTimes(LIMITE_DOWNLOADS_ANEXO_POR_MINUTO);
    await baixar('conta-b').expect(200);
  });

  it('registra o semáforo no módulo de produção e lê a capacidade do ambiente (padrão 6)', () => {
    // Decisão do usuário (2026-12-11, macro de dezembro): chat e fotos dividem um semáforo único, registrado no
    // módulo compartilhado que o chat importa, em vez de uma instância própria do chat.
    expect(Reflect.getMetadata('imports', ChatAcompanhamentoModule) ?? []).toContain(TransferenciasBinariasModule);
    const providers: unknown[] = Reflect.getMetadata('providers', TransferenciasBinariasModule) ?? [];
    expect(providers).toContain(SemaforoAnexos);
    expect(providers).toContainEqual(expect.objectContaining({ provide: ANEXOS_SIMULTANEOS }));
    expect(Reflect.getMetadata('providers', ChatAcompanhamentoModule) ?? []).not.toContain(SemaforoAnexos);
    expect(anexosSimultaneosDoAmbiente(undefined)).toBe(6);
    expect(anexosSimultaneosDoAmbiente('')).toBe(6);
    expect(anexosSimultaneosDoAmbiente('4')).toBe(4);
    expect(() => anexosSimultaneosDoAmbiente('0')).toThrow('inteiro positivo');
    expect(() => anexosSimultaneosDoAmbiente('1.5')).toThrow('inteiro positivo');
  });

  it('conta vagas por conta e por processo e não libera duas vezes a mesma vaga', () => {
    const local = new SemaforoAnexos(2);
    const a = local.tentarEntrar('a');
    if (!('sair' in a)) throw new Error('a deveria entrar');
    expect(local.tentarEntrar('a')).toEqual({ recusa: 'conta' });
    const b = local.tentarEntrar('b');
    expect(local.tentarEntrar('c')).toEqual({ recusa: 'processo' });
    expect(local.ocupados).toBe(2);
    a.sair();
    a.sair();
    expect(local.ocupados).toBe(1);
    expect(local.emCursoDa('a')).toBe(0);
    expect(local.emCursoDa('b')).toBe(1);
    expect(local.tentarEntrar('c')).toHaveProperty('sair');
    expect(local.tentarEntrar('a')).toEqual({ recusa: 'processo' });
    if ('sair' in b) b.sair();
    expect(local.emCursoDa('b')).toBe(0);
  });
});
