import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import request = require('supertest');

import { PrismaService } from '../prisma/prisma.service';

import { PRAZO_BANCO_MS, SaudeController } from './saude.controller';

describe('SaudeController', () => {
  let app: INestApplication;
  const consultar = jest.fn();

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({
      controllers: [SaudeController],
      providers: [{ provide: PrismaService, useValue: { $queryRaw: consultar } }],
    }).compile();
    app = modulo.createNestApplication();
    await app.init();
  });
  beforeEach(() => { consultar.mockReset(); });
  afterEach(() => { jest.restoreAllMocks(); });
  afterAll(async () => { await app.close(); });

  it('viva responde sem autenticação e sem tocar no banco, mesmo sob muitas chamadas', async () => {
    for (let i = 0; i < 40; i += 1) {
      const resposta = await request(app.getHttpServer()).get('/saude').expect(200);
      expect(resposta.body).toEqual({ status: 'ok' });
      expect(resposta.headers['cache-control']).toBe('no-store');
    }
    expect(consultar).not.toHaveBeenCalled();
  });

  it('pronta responde 200 com o banco de pé', async () => {
    consultar.mockResolvedValue([{ ok: 1 }]);
    await request(app.getHttpServer()).get('/saude/pronta').expect(200, { status: 'ok' });
  });

  it('pronta responde 503 sem vazar o erro do banco', async () => {
    consultar.mockRejectedValue(new Error('host interno do banco'));
    const resposta = await request(app.getHttpServer()).get('/saude/pronta').expect(503);
    expect(JSON.stringify(resposta.body)).not.toContain('host interno');
  });

  it('pronta não espera para sempre por um banco que não responde', async () => {
    consultar.mockReturnValue(new Promise(() => undefined));
    const original = global.setTimeout;
    jest.spyOn(global, 'setTimeout').mockImplementation(((acao: () => void, ms?: number) =>
      original(acao, ms === PRAZO_BANCO_MS ? 5 : ms)) as typeof setTimeout);
    await request(app.getHttpServer()).get('/saude/pronta').expect(503);
  });

  it('fica fora do documento OpenAPI (a lista de rotas é fixa em openapi.e2e-spec)', () => {
    const doc = SwaggerModule.createDocument(app, new DocumentBuilder().build());
    expect(Object.keys(doc.paths)).toEqual([]);
  });
});
