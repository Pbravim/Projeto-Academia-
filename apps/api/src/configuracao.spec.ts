import { randomBytes } from 'node:crypto';

import { Controller, Get, INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import request = require('supertest');

import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { LocalAuthGuard } from './auth/guards/local-auth.guard';
import { configurarAplicacao, origensCorsDoAmbiente, trustProxyDoAmbiente, validarAmbienteDeProducao } from './configuracao';

@Controller('sonda')
class SondaController {
  @Get()
  ler() { return { ok: true }; }
}

async function subir(ambiente: NodeJS.ProcessEnv): Promise<INestApplication> {
  const modulo = await Test.createTestingModule({
    imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1000 }])],
    controllers: [AuthController, SondaController],
    providers: [{ provide: AuthService, useValue: { login: jest.fn().mockResolvedValue({ accessToken: 'a' }) } }],
  }).overrideGuard(LocalAuthGuard).useValue({
    canActivate: (contexto: { switchToHttp(): { getRequest(): { user?: unknown } } }) => {
      contexto.switchToHttp().getRequest().user = { id: 'u1', email: 'a@a.com' };
      return true;
    },
  }).compile();
  const app = modulo.createNestApplication<NestExpressApplication>();
  configurarAplicacao(app, ambiente);
  await app.init();
  return app;
}

describe('origensCorsDoAmbiente', () => {
  it('sem valor não há CORS', () => {
    expect(origensCorsDoAmbiente(undefined)).toBeNull();
    expect(origensCorsDoAmbiente('  ')).toBeNull();
  });

  it('separa por vírgula e ignora espaços', () => {
    expect(origensCorsDoAmbiente('https://a.test, http://localhost:5173,')).toEqual(['https://a.test', 'http://localhost:5173']);
  });

  it.each(['*', 'painel.test', 'https://a.test/', 'https://a.test/painel', 'null', 'ftp://a.test'])('recusa %s', (valor) => {
    expect(() => origensCorsDoAmbiente(valor)).toThrow('CORS_ORIGINS');
  });
});

describe('trustProxyDoAmbiente', () => {
  it('aceita ausência, número de saltos e lista', () => {
    expect(trustProxyDoAmbiente(undefined)).toBeNull();
    expect(trustProxyDoAmbiente('')).toBeNull();
    expect(trustProxyDoAmbiente('0')).toBe(0);
    expect(trustProxyDoAmbiente('2')).toBe(2);
    expect(trustProxyDoAmbiente('loopback, 10.0.0.0/8,fd00::/8')).toEqual(['loopback', '10.0.0.0/8', 'fd00::/8']);
  });

  it.each(['true', '-1', '1.5', 'proxy.interno', '10.0.0.0/99', '10.0.0.0/', 'fd00::/129', ','])('recusa %s', (valor) => {
    expect(() => trustProxyDoAmbiente(valor)).toThrow('TRUST_PROXY');
  });
});

describe('validarAmbienteDeProducao', () => {
  const valido = () => ({
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://banco.test/academia',
    JWT_ACCESS_SECRET: randomBytes(32).toString('hex'),
  });

  it('fora de produção não exige nada', () => {
    expect(() => validarAmbienteDeProducao({})).not.toThrow();
    expect(() => validarAmbienteDeProducao({ NODE_ENV: 'test' })).not.toThrow();
  });

  it('aceita um ambiente completo', () => {
    expect(() => validarAmbienteDeProducao(valido())).not.toThrow();
  });

  it('lista tudo o que falta de uma vez', () => {
    expect(() => validarAmbienteDeProducao({ NODE_ENV: 'production' })).toThrow(/DATABASE_URL[\s\S]*JWT_ACCESS_SECRET/);
  });

  it('recusa banco que não é Postgres', () => {
    expect(() => validarAmbienteDeProducao({ ...valido(), DATABASE_URL: 'mysql://banco.test/x' })).toThrow('DATABASE_URL');
  });

  it.each([
    ['curto', 'abc123'],
    ['repetido', 'x'.repeat(64)],
    ['de exemplo', `troque-este-valor-${'0123456789'.repeat(3)}`],
    ['de teste', `e2e-access-secret-${'0123456789'.repeat(3)}`],
  ])('recusa segredo %s sem mostrar o valor', (_nome, segredo) => {
    let mensagem = '';
    try { validarAmbienteDeProducao({ ...valido(), JWT_ACCESS_SECRET: segredo }); } catch (erro) { mensagem = (erro as Error).message; }
    expect(mensagem).toContain('JWT_ACCESS_SECRET');
    expect(mensagem).not.toContain(segredo);
  });
});

describe('configurarAplicacao', () => {
  let app: INestApplication;
  afterEach(async () => { await app.close(); });

  const entrar = (ip: string) => request(app.getHttpServer()).post('/api/v1/auth/login').set('X-Forwarded-For', ip).send({});

  it('sem CORS_ORIGINS não manda cabeçalho de CORS', async () => {
    app = await subir({});
    const resposta = await request(app.getHttpServer()).get('/api/v1/sonda').set('Origin', 'https://painel.test').expect(200);
    expect(resposta.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('com CORS_ORIGINS libera só as origens da lista e expõe o Retry-After', async () => {
    app = await subir({ CORS_ORIGINS: 'https://painel.test' });
    const permitida = await request(app.getHttpServer()).get('/api/v1/sonda').set('Origin', 'https://painel.test');
    expect(permitida.headers['access-control-allow-origin']).toBe('https://painel.test');
    expect(permitida.headers['access-control-expose-headers']).toContain('Retry-After');
    const outra = await request(app.getHttpServer()).get('/api/v1/sonda').set('Origin', 'https://outra.test');
    expect(outra.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('responde ao preflight com Authorization', async () => {
    app = await subir({ CORS_ORIGINS: 'https://painel.test' });
    const resposta = await request(app.getHttpServer()).options('/api/v1/sonda')
      .set('Origin', 'https://painel.test').set('Access-Control-Request-Method', 'PUT')
      .set('Access-Control-Request-Headers', 'authorization').expect(204);
    expect(resposta.headers['access-control-allow-methods']).toContain('PUT');
    expect(resposta.headers['access-control-allow-headers']).toContain('authorization');
  });

  it('sem TRUST_PROXY o X-Forwarded-For não escapa do limite por IP', async () => {
    app = await subir({});
    for (let i = 0; i < 5; i += 1) await entrar(`203.0.113.${i}`).expect(200);
    await entrar('203.0.113.99').expect(429);
  });

  it('com TRUST_PROXY o limite conta o IP real de cada cliente', async () => {
    app = await subir({ TRUST_PROXY: '1' });
    for (let i = 0; i < 5; i += 1) await entrar('203.0.113.1').expect(200);
    await entrar('203.0.113.1').expect(429);
    await entrar('203.0.113.2').expect(200);
    // O que o cliente escreve à esquerda não conta: vale o endereço que o proxy acrescentou.
    await entrar('198.51.100.7, 203.0.113.1').expect(429);
  });
});
