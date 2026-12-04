import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = 'avaliacoes-e2e-' + 'x'.repeat(32);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const rota = '/api/v1/avaliacoes/vinculos';
const prefixo = `avaliacao-${randomUUID()}`;
const data = '2026-11-25';

describe('Avaliações do personal (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  async function conta(nome: string, personal = false, piloto = personal) {
    const user = await prisma.user.create({ data: {
      email: `${prefixo}-${randomUUID()}@example.test`, password: randomUUID(), name: nome,
      cadastroProfissional: personal ? { create: {
        nome, estado: 'APROVADO', numeroRegistro: '123G', conselhoRegional: 'CREF',
        aprovadoEm: new Date(), revisadoEm: new Date(), revisorId: 'e2e', validadeCip: new Date('2099-12-31'),
      } } : undefined,
      liberacoesPilotoProfissional: piloto ? { create: { concedidoEm: new Date(), concedidoPor: 'e2e' } } : undefined,
    } });
    return {
      id: user.id,
      token: app.get(JwtService).sign({ sub: user.id, email: user.email }, { secret: process.env.JWT_ACCESS_SECRET }),
    };
  }

  async function vinculo(personalId: string, alunoId: string) {
    return (await prisma.vinculoAcompanhamento.create({
      data: { personalId, alunoId, iniciadoEm: new Date() },
    })).id;
  }

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = modulo.createNestApplication();
    app.useGlobalPipes(buildValidationPipe());
    app.setGlobalPrefix('api/v1');
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { email: { startsWith: prefixo } } });
    await app?.close();
  });

  const auth = (req: request.Test, token: string) => req.auth(token, { type: 'bearer' });
  const get = (token: string, path: string) => auth(request(app.getHttpServer()).get(path), token);
  const put = (token: string, path: string, body: object) => auth(request(app.getHttpServer()).put(path), token).send(body);
  const post = (token: string, path: string) => auth(request(app.getHttpServer()).post(path), token);

  it('mantém rascunhos privados, publica a avaliação datada e preserva só a leitura do aluno ao encerrar', async () => {
    const [personal, aluno, outroPersonal, outroAluno] = await Promise.all([
      conta('Personal', true), conta('Aluno'), conta('Outro personal', true), conta('Outro aluno'),
    ]);
    const idVinculo = await vinculo(personal.id, aluno.id);
    const idOutroVinculo = await vinculo(outroPersonal.id, aluno.id);
    const base = `${rota}/${idVinculo}`;
    const item = `${base}/${randomUUID()}`;
    const privado = `${base}/${randomUUID()}`;
    const campos = {
      data, objetivos: 'Ganhar força', experiencia: 'Dois anos', limitacoes: 'Relato do aluno',
      observacoes: 'Reavaliar em janeiro', pesoKg: 72.5, alturaCm: 175,
      circunferencias: [{ nome: 'Braço direito', valorCm: 30.2 }],
      testes: [{ nome: 'Prancha', resultado: '1 min e 30', unidade: 'tempo' }],
    };
    await request(app.getHttpServer()).get(`${base}/consulta/aluno`).expect(401);
    await put(outroPersonal.token, item, campos).expect(404);
    await put(aluno.token, item, campos).expect(403);
    await get(outroAluno.token, `${base}/consulta/aluno`).expect(404);
    await get(outroPersonal.token, `${base}/consulta/personal`).expect(404);
    const { body: rascunho } = await put(personal.token, item, { data }).expect(200);
    expect(rascunho).toMatchObject({ data, publicadaEm: null, circunferencias: [], testes: [] });
    const { body: atualizado } = await put(personal.token, item, campos).expect(200);
    expect(atualizado).toMatchObject({ ...campos, id: rascunho.id, publicadaEm: null });
    await put(personal.token, privado, { data, observacoes: 'Privado' }).expect(200);
    await get(aluno.token, `${base}/consulta/aluno`).expect(200, []);
    await get(personal.token, `${base}/consulta/personal`).expect(200).expect(({ body }) => expect(body).toContainEqual(atualizado));
    await get(outroPersonal.token, `${rota}/${idOutroVinculo}/consulta/personal`).expect(200, []);
    const itemEmOutroVinculo = `${rota}/${idOutroVinculo}/${rascunho.id}`;
    await put(outroPersonal.token, itemEmOutroVinculo, campos).expect(404);
    await post(outroPersonal.token, `${itemEmOutroVinculo}/publicar`).expect(404);
    await post(outroPersonal.token, `${item}/publicar`).expect(404);
    const [primeira, segunda] = await Promise.all([
      post(personal.token, `${item}/publicar`).expect(200), post(personal.token, `${item}/publicar`).expect(200),
    ]);
    expect(primeira.body).toMatchObject({ ...campos, id: rascunho.id, publicadaEm: expect.any(String) });
    expect(segunda.body).toEqual(primeira.body);
    await put(personal.token, item, { data, objetivos: 'Alteração' }).expect(409);
    await get(aluno.token, `${base}/consulta/aluno`).expect(200, [primeira.body]);
    await post(aluno.token, `/api/v1/vinculos-acompanhamento/aluno/${idVinculo}/encerrar`).expect(200);
    await put(personal.token, privado, campos).expect(404);
    await post(personal.token, `${privado}/publicar`).expect(404);
    await get(personal.token, `${base}/consulta/personal`).expect(404);
    await get(aluno.token, `${base}/consulta/aluno`).expect(200, [primeira.body]).expect('Cache-Control', 'no-store');
    const novoVinculo = await vinculo(personal.id, aluno.id);
    await get(personal.token, `${rota}/${novoVinculo}/consulta/personal`).expect(200, []);
    await get(aluno.token, `${rota}/${novoVinculo}/consulta/aluno`).expect(200, []);
  });

  it('rejeita alterações de autoridade, medidas e testes inválidos', async () => {
    const [personal, aluno, semPiloto] = await Promise.all([conta('Personal', true), conta('Aluno'), conta('Sem piloto', true, false)]);
    const base = `${rota}/${await vinculo(personal.id, aluno.id)}`;
    const item = `${base}/${randomUUID()}`;
    const semAcesso = `${rota}/${await vinculo(semPiloto.id, aluno.id)}`;
    await put(semPiloto.token, `${semAcesso}/${randomUUID()}`, { data }).expect(403);
    await get(semPiloto.token, `${semAcesso}/consulta/personal`).expect(403);
    for (const campos of [
      { data: '2026-02-30' }, { data: '2026-01-01T00:00:00Z' }, { data, pesoKg: '70' },
      { data, alturaCm: 0 }, { data, publicadaEm: new Date().toISOString() },
      { data, circunferencias: [null] }, { data, testes: [{ nome: 'Prancha', resultado: '2' }] },
      { data, testes: [{ nome: '  ', resultado: '2', unidade: 's' }] },
    ]) await put(personal.token, item, campos).expect(400);
    await post(personal.token, `${item}/publicar`).expect(404);
    await get(aluno.token, `${base}/consulta/aluno`).expect(200, []);
  });

  it('expõe o contrato OpenAPI das rotas autenticadas', () => {
    const { paths, components } = SwaggerModule.createDocument(app, new DocumentBuilder().addBearerAuth().build());
    expect(paths[`${rota}/{vinculoId}/{id}`].put).toMatchObject({
      security: [{ bearer: [] }],
      requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/SalvarAvaliacaoDto' } } } },
      responses: { '409': { content: { 'application/json': { schema: { required: ['statusCode', 'message'] } } } } },
    });
    expect(components?.schemas?.SalvarAvaliacaoDto).toMatchObject({
      required: ['data'],
      properties: { testes: { items: { $ref: '#/components/schemas/TesteAvaliacaoDto' } } },
    });
    expect(paths[`${rota}/{vinculoId}/consulta/{papel}`].get?.responses?.['200']).toMatchObject({
      content: { 'application/json': { schema: { items: { $ref: '#/components/schemas/AvaliacaoDto' } } } },
    });
  });
});
