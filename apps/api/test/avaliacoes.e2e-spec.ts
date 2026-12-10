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
const pngInventado = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/s2cAAAAASUVORK5CYII=', 'base64');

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
  const foto = (token: string, path: string, conteudo = pngInventado, tipo = 'image/png') =>
    auth(request(app.getHttpServer()).post(path), token).attach('foto', conteudo, { filename: 'inventada.png', contentType: tipo });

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

  it('autoriza fotos por conta, vínculo, papel e estado, deduplica o reenvio e serializa publicação', async () => {
    const [personal, aluno, outraConta, outroPersonal, personalRevogado, alunoRevogado] = await Promise.all([
      conta('Personal com fotos', true), conta('Aluna com fotos'), conta('Outra conta'), conta('Outro personal', true),
      conta('Personal revogado', true), conta('Aluno do personal revogado'),
    ]);
    const idVinculo = await vinculo(personal.id, aluno.id);
    const idOutroVinculo = await vinculo(outroPersonal.id, aluno.id);
    const base = `${rota}/${idVinculo}`;
    const id = randomUUID();
    const item = `${base}/${id}`;
    await put(personal.token, item, { data }).expect(200);
    await request(app.getHttpServer()).post(`${item}/fotos`)
      .attach('foto', pngInventado, { filename: 'inventada.png', contentType: 'image/png' }).expect(401);
    const primeiro = await foto(personal.token, `${item}/fotos`).expect(200);
    const repetido = await foto(personal.token, `${item}/fotos`).expect(200);
    expect(primeiro.body.id).toEqual(repetido.body.id);
    await foto(personal.token, `${item}/fotos`, Buffer.from('bytes inválidos'), 'image/png').expect(400);
    await foto(personal.token, `${item}/fotos`, Buffer.alloc(20 * 1024 * 1024 + 1), 'image/png').expect(400);
    await foto(personal.token, `${item}/fotos`, pngInventado, 'image/jpeg').expect(400);
    await foto(aluno.token, `${item}/fotos`).expect(403);
    await foto(outroPersonal.token, `${rota}/${idOutroVinculo}/${id}/fotos`).expect(404);
    await get(aluno.token, `${base}/consulta/aluno/${id}/fotos/${primeiro.body.id}`).expect(404);
    await get(outraConta.token, `${base}/consulta/aluno/${id}/fotos/${primeiro.body.id}`).expect(404);
    await get(aluno.token, `${base}/consulta/personal/${id}/fotos/${primeiro.body.id}`).expect(403);
    await get(personal.token, `${base}/consulta/personal/${id}/fotos/${randomUUID()}`).expect(404);
    await get(personal.token, `${rota}/${idOutroVinculo}/consulta/personal/${id}/fotos/${primeiro.body.id}`).expect(404);
    await get(personal.token, `${base}/consulta/personal`).expect(200).expect(({ body }) => {
      expect(body[0].fotos).toEqual([{ id: primeiro.body.id, tipo: 'image/png', tamanho: pngInventado.length }]);
    });
    await get(personal.token, `${base}/consulta/personal/${id}/fotos/${primeiro.body.id}`).expect(200)
      .expect('Content-Type', 'image/png');
    await get(aluno.token, `${base}/consulta/aluno`).expect(200, []);

    const corridaId = randomUUID();
    const corrida = `${base}/${corridaId}`;
    await put(personal.token, corrida, { data }).expect(200);
    const [upload, publicacao] = await Promise.all([
      foto(personal.token, `${corrida}/fotos`), post(personal.token, `${corrida}/publicar`),
    ]);
    expect([200, 409]).toContain(upload.status);
    expect(publicacao.status).toBe(200);
    await foto(personal.token, `${corrida}/fotos`).expect(409);

    const mesmaImagemOutraAvaliacaoId = randomUUID();
    const outraAvaliacao = `${base}/${mesmaImagemOutraAvaliacaoId}`;
    await put(personal.token, outraAvaliacao, { data }).expect(200);
    const outraFoto = await foto(personal.token, `${outraAvaliacao}/fotos`).expect(200);
    expect(outraFoto.body.id).not.toEqual(primeiro.body.id);

    await post(personal.token, `${item}/publicar`).expect(200);
    await get(aluno.token, `${base}/consulta/aluno`).expect(200).expect(({ body }) => {
      expect(body).toContainEqual(expect.objectContaining({
        id,
        fotos: [{ id: primeiro.body.id, tipo: 'image/png', tamanho: pngInventado.length }],
      }));
    });
    const binario = await get(aluno.token, `${base}/consulta/aluno/${id}/fotos/${primeiro.body.id}`)
      .buffer(true).parse((resposta, callback) => {
        const partes: Buffer[] = [];
        resposta.on('data', (parte: Buffer) => partes.push(Buffer.from(parte)));
        resposta.on('end', () => callback(null, Buffer.concat(partes)));
      }).expect(200).expect('Content-Type', 'image/png').expect('Cache-Control', 'private, no-store')
      .expect('X-Content-Type-Options', 'nosniff');
    expect(binario.body).toEqual(pngInventado);
    await post(aluno.token, `/api/v1/vinculos-acompanhamento/aluno/${idVinculo}/encerrar`).expect(200);
    await get(personal.token, `${base}/consulta/personal/${id}/fotos/${primeiro.body.id}`).expect(404);
    await get(aluno.token, `${base}/consulta/aluno/${id}/fotos/${primeiro.body.id}`).expect(200);

    const revogadoVinculo = await vinculo(personalRevogado.id, alunoRevogado.id);
    const revogadoId = randomUUID();
    const revogado = `${rota}/${revogadoVinculo}/${revogadoId}`;
    await put(personalRevogado.token, revogado, { data }).expect(200);
    const fotoRevogada = await foto(personalRevogado.token, `${revogado}/fotos`).expect(200);
    await prisma.liberacaoPilotoProfissional.updateMany({
      where: { userId: personalRevogado.id, revogadoEm: null }, data: { revogadoEm: new Date(), revogadoPor: 'e2e' },
    });
    await get(personalRevogado.token, `${rota}/${revogadoVinculo}/consulta/personal/${revogadoId}/fotos/${fotoRevogada.body.id}`)
      .expect(403);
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
    expect(paths[`${rota}/{vinculoId}/{id}/fotos`].post).toMatchObject({
      security: [{ bearer: [] }],
      requestBody: { content: { 'multipart/form-data': { schema: {
        required: ['foto'], properties: { foto: { type: 'string', format: 'binary' } },
      } } } },
      responses: {
        '409': { content: { 'application/json': { schema: { required: ['statusCode', 'message'] } } } },
        '413': { content: { 'application/json': { schema: { required: ['statusCode', 'message'] } } } },
      },
    });
    expect(paths[`${rota}/{vinculoId}/consulta/{papel}/{id}/fotos/{fotoId}`].get).toMatchObject({
      security: [{ bearer: [] }],
      responses: { '200': { content: {
        'image/jpeg': { schema: { type: 'string', format: 'binary' } },
        'image/png': { schema: { type: 'string', format: 'binary' } },
      } } },
    });
    expect(components?.schemas?.AvaliacaoDto).toMatchObject({
      properties: { fotos: { type: 'array', items: { $ref: '#/components/schemas/FotoAvaliacaoDto' } } },
    });
  });
});
