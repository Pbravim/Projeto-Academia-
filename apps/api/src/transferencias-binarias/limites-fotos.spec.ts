import { randomUUID } from 'node:crypto';

import { type ExecutionContext, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import request = require('supertest');

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AvaliacoesController } from '../avaliacoes/avaliacoes.controller';
import { AvaliacoesModule } from '../avaliacoes/avaliacoes.module';
import { AvaliacoesService } from '../avaliacoes/avaliacoes.service';
import { CompartilhamentoItensController } from '../vinculos-acompanhamento/compartilhamento-itens.controller';
import { CompartilhamentoItensService } from '../vinculos-acompanhamento/compartilhamento-itens.service';
import { VinculoAcompanhamentoModule } from '../vinculos-acompanhamento/vinculo-acompanhamento.module';

import {
  ANEXOS_SIMULTANEOS, LIMITE_DOWNLOADS_FOTO_POR_MINUTO, LIMITE_ENVIOS_FOTO_POR_MINUTO, SemaforoAnexos,
} from './limites-transferencia';
import { TransferenciasBinariasModule } from './transferencias-binarias.module';

const vinculo = randomUUID();
const avaliacao = randomUUID();
const fotoId = randomUUID();
const rotaEnvio = `/avaliacoes/vinculos/${vinculo}/${avaliacao}/fotos`;
const rotaDownload = `/avaliacoes/vinculos/${vinculo}/consulta/aluno/${avaliacao}/fotos/${fotoId}`;
const rotaCompartilhada = `/vinculos-acompanhamento/personal/${vinculo}/compartilhamentos/itens/fotos/${fotoId}`;
const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const CAPACIDADE = 2;

async function esperar(condicao: () => boolean, limiteMs = 3000) {
  const inicio = Date.now();
  while (!condicao()) {
    if (Date.now() - inicio > limiteMs) throw new Error('Condição não atingida a tempo.');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe('Limites das fotos de avaliação e da foto concedida por item', () => {
  let app: INestApplication;
  let semaforo: SemaforoAnexos;
  const foto = () => ({ tipo: 'image/png', tamanho: png.length, conteudo: png });
  const avaliacoes = {
    anexarFoto: jest.fn(async (): Promise<{ id: string }> => ({ id: fotoId })),
    abrirFoto: jest.fn(async () => foto()),
  };
  const itens = { abrirFoto: jest.fn(async () => foto()) };
  /** Faz o próximo envio ficar "gravando" até a função devolvida ser chamada. */
  const envioLento = () => {
    let concluir: (() => void) | undefined;
    avaliacoes.anexarFoto.mockImplementationOnce(() => new Promise((resolve) => { concluir = () => resolve({ id: fotoId }); }));
    return () => concluir?.();
  };

  const enviar = (conta: string) => request(app.getHttpServer()).post(rotaEnvio).set('x-conta', conta)
    .attach('foto', png, { filename: 'f.png', contentType: 'image/png' });
  const baixar = (conta: string) => request(app.getHttpServer()).get(rotaDownload).set('x-conta', conta);
  const baixarCompartilhada = (conta: string) => request(app.getHttpServer()).get(rotaCompartilhada).set('x-conta', conta);

  beforeEach(async () => {
    const modulo = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 30 }])],
      controllers: [AvaliacoesController, CompartilhamentoItensController],
      providers: [
        { provide: AvaliacoesService, useValue: avaliacoes },
        { provide: CompartilhamentoItensService, useValue: itens },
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

  it('uma conta com foto em envio recebe 429 nas três rotas de foto, sem chamar o serviço, e as outras contas seguem', async () => {
    const concluir = envioLento();
    const lento = enviar('conta-a').then((resposta) => resposta);
    await esperar(() => avaliacoes.anexarFoto.mock.calls.length === 1);

    const recusado = await enviar('conta-a').expect(429);
    expect(recusado.headers['retry-after']).toBe('5');
    expect(recusado.body).toMatchObject({ code: 'ANEXO_EM_CURSO_NA_CONTA' });
    await baixar('conta-a').expect(429).expect('Retry-After', '5');
    await baixarCompartilhada('conta-a').expect(429).expect('Retry-After', '5');
    expect(avaliacoes.anexarFoto).toHaveBeenCalledTimes(1);
    expect(avaliacoes.abrirFoto).not.toHaveBeenCalled();
    expect(itens.abrirFoto).not.toHaveBeenCalled();

    await baixar('conta-b').expect(200).expect('Content-Type', 'image/png');
    await baixarCompartilhada('conta-c').expect(200).expect('Content-Type', 'image/png');

    concluir();
    expect((await lento).status).toBe(200);
    await esperar(() => semaforo.ocupados === 0);
    expect(semaforo.emCursoDa('conta:conta-a')).toBe(0);
    await enviar('conta-a').expect(200);
  });

  it('responde 503 com Retry-After nas três rotas quando as vagas do processo estão ocupadas', async () => {
    const concluirA = envioLento();
    const lentoA = enviar('conta-a').then((r) => r);
    await esperar(() => avaliacoes.anexarFoto.mock.calls.length === 1);
    const concluirB = envioLento();
    const lentoB = enviar('conta-b').then((r) => r);
    await esperar(() => avaliacoes.anexarFoto.mock.calls.length === CAPACIDADE);

    const recusado = await enviar('conta-c').expect(503);
    expect(recusado.headers['retry-after']).toBe('5');
    expect(recusado.body).toMatchObject({ code: 'ANEXOS_OCUPADOS' });
    await baixar('conta-c').expect(503).expect('Retry-After', '5');
    await baixarCompartilhada('conta-c').expect(503).expect('Retry-After', '5');
    expect(avaliacoes.anexarFoto).toHaveBeenCalledTimes(CAPACIDADE);
    expect(avaliacoes.abrirFoto).not.toHaveBeenCalled();
    expect(itens.abrirFoto).not.toHaveBeenCalled();

    concluirA();
    concluirB();
    expect((await Promise.all([lentoA, lentoB])).map((r) => r.status)).toEqual([200, 200]);
    await esperar(() => semaforo.ocupados === 0);
    await enviar('conta-c').expect(200);
    await baixarCompartilhada('conta-c').expect(200);
  });

  it('libera a vaga quando o serviço falha', async () => {
    avaliacoes.abrirFoto.mockRejectedValueOnce(new Error('falha inventada'));
    await baixar('conta-a').expect(500);
    itens.abrirFoto.mockRejectedValueOnce(new Error('falha inventada'));
    await baixarCompartilhada('conta-a').expect(500);
    await esperar(() => semaforo.ocupados === 0);
    await enviar('conta-a').expect(200);
  });

  it(`responde 429 depois de ${LIMITE_ENVIOS_FOTO_POR_MINUTO} envios de foto da mesma conta no minuto, sem afetar outra conta`, async () => {
    for (let i = 0; i < LIMITE_ENVIOS_FOTO_POR_MINUTO; i += 1) await enviar('conta-a').expect(200);
    const recusado = await enviar('conta-a').expect(429);
    expect(recusado.body).not.toMatchObject({ code: 'ANEXO_EM_CURSO_NA_CONTA' });
    expect(avaliacoes.anexarFoto).toHaveBeenCalledTimes(LIMITE_ENVIOS_FOTO_POR_MINUTO);
    await enviar('conta-b').expect(200);
    await baixar('conta-a').expect(200);
  });

  it(`responde 429 depois de ${LIMITE_DOWNLOADS_FOTO_POR_MINUTO} downloads da mesma conta no minuto, em cada rota`, async () => {
    for (let i = 0; i < LIMITE_DOWNLOADS_FOTO_POR_MINUTO; i += 1) await baixar('conta-a').expect(200);
    await baixar('conta-a').expect(429);
    expect(avaliacoes.abrirFoto).toHaveBeenCalledTimes(LIMITE_DOWNLOADS_FOTO_POR_MINUTO);
    await baixar('conta-b').expect(200);

    for (let i = 0; i < LIMITE_DOWNLOADS_FOTO_POR_MINUTO; i += 1) await baixarCompartilhada('conta-a').expect(200);
    await baixarCompartilhada('conta-a').expect(429);
    expect(itens.abrirFoto).toHaveBeenCalledTimes(LIMITE_DOWNLOADS_FOTO_POR_MINUTO);
  });

  it('os módulos de produção das fotos importam o módulo compartilhado, que registra e exporta o semáforo', () => {
    const imports = (modulo: object): unknown[] => Reflect.getMetadata('imports', modulo) ?? [];
    expect(imports(AvaliacoesModule)).toContain(TransferenciasBinariasModule);
    expect(imports(VinculoAcompanhamentoModule)).toContain(TransferenciasBinariasModule);
    const providers: unknown[] = Reflect.getMetadata('providers', TransferenciasBinariasModule) ?? [];
    expect(providers).toContain(SemaforoAnexos);
    expect(providers).toContainEqual(expect.objectContaining({ provide: ANEXOS_SIMULTANEOS }));
    expect(Reflect.getMetadata('exports', TransferenciasBinariasModule)).toContain(SemaforoAnexos);
  });

  it('o módulo compartilhado monta um semáforo único com a capacidade do ambiente', async () => {
    const anterior = process.env.CHAT_ANEXOS_SIMULTANEOS;
    process.env.CHAT_ANEXOS_SIMULTANEOS = '3';
    try {
      const modulo = await Test.createTestingModule({ imports: [TransferenciasBinariasModule] }).compile();
      const unico = modulo.get(SemaforoAnexos);
      for (let i = 0; i < 3; i += 1) expect(unico.tentarEntrar(`conta-${i}`)).toHaveProperty('sair');
      expect(unico.tentarEntrar('conta-4')).toEqual({ recusa: 'processo' });
      await modulo.close();
    } finally {
      if (anterior === undefined) delete process.env.CHAT_ANEXOS_SIMULTANEOS;
      else process.env.CHAT_ANEXOS_SIMULTANEOS = anterior;
    }
  });
});
