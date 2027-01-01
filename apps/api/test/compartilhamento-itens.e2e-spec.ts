import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = 'compartilhamento-itens-e2e-' + 'x'.repeat(32);
process.env.DATABASE_URL ||= 'postgresql://postgres:postgres@127.0.0.1:55495/academia_095_test';

const rota = '/api/v1/vinculos-acompanhamento';
const prefixo = `itens-${randomUUID()}`;
// Fixtures inventadas: dois PNG 1x1 distintos (bytes diferentes => hashes diferentes).
const pngA = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/s2cAAAAASUVORK5CYII=', 'base64');
const pngB = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
interface Conta { id: string; token: string }

function binario(resposta: request.Response, callback: (erro: Error | null, corpo: Buffer) => void) {
  const fluxo = resposta as unknown as NodeJS.ReadableStream;
  const partes: Buffer[] = [];
  fluxo.on('data', (parte: Buffer) => partes.push(Buffer.from(parte)));
  fluxo.on('end', () => callback(null, Buffer.concat(partes)));
}

describe('Compartilhamento de fotos e avaliações por item (PostgreSQL descartável)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let aluno: Conta;
  let outroAluno: Conta;
  let personal: Conta;
  let outroPersonal: Conta;
  let vinculoOrigem: string;
  let vinculoDestino: string;
  let vinculoOutroAluno: string;
  let avaliacaoA: string;
  let avaliacaoB: string;
  let rascunho: string;
  let avaliacaoOutroAluno: string;
  let fotoA: string;
  let fotoB: string;
  let fotoOutroAluno: string;
  const userIds: string[] = [];

  const criarConta = async (nome: string, profissional = false): Promise<Conta> => {
    const conta = await prisma.user.create({ data: {
      email: `${prefixo}-${randomUUID()}@example.test`, name: nome, password: randomUUID(),
      cadastroProfissional: profissional ? { create: {
        nome, estado: 'APROVADO', numeroRegistro: '4321', conselhoRegional: 'CREF', aprovadoEm: new Date(),
        revisadoEm: new Date(), revisorId: 'fixture', validadeCip: new Date('2099-12-31'),
      } } : undefined,
      liberacoesPilotoProfissional: profissional ? { create: { concedidoPor: 'fixture', concedidoEm: new Date() } } : undefined,
    } });
    userIds.push(conta.id);
    const token = app.get(JwtService).sign({ sub: conta.id, email: conta.email }, { secret: process.env.JWT_ACCESS_SECRET });
    return { id: conta.id, token };
  };

  const criarVinculo = async (titular: Conta, estudante: Conta) => (await prisma.vinculoAcompanhamento.create({
    data: { personalId: titular.id, alunoId: estudante.id, iniciadoEm: new Date() },
  })).id;

  const avaliacoes = (vinculoId: string) => `/api/v1/avaliacoes/vinculos/${vinculoId}`;
  const criarAvaliacao = async (titular: Conta, vinculoId: string, data: string, fotos: Buffer[], publicar = true) => {
    const id = randomUUID();
    await request(app.getHttpServer()).put(`${avaliacoes(vinculoId)}/${id}`).auth(titular.token, { type: 'bearer' })
      .send({ data, objetivos: `Objetivo ${data}`, pesoKg: 70 }).expect(200);
    const fotoIds: string[] = [];
    for (const conteudo of fotos) {
      const { body } = await request(app.getHttpServer()).post(`${avaliacoes(vinculoId)}/${id}/fotos`)
        .auth(titular.token, { type: 'bearer' }).attach('foto', conteudo, { filename: 'inventada.png', contentType: 'image/png' }).expect(200);
      fotoIds.push(body.id);
    }
    if (publicar) await request(app.getHttpServer()).post(`${avaliacoes(vinculoId)}/${id}/publicar`).auth(titular.token, { type: 'bearer' }).expect(200);
    return { id, fotoIds };
  };

  const opcoes = (conta: Conta, vinculoId: string, cursor?: string) => request(app.getHttpServer())
    .get(`${rota}/aluno/${vinculoId}/compartilhamentos/itens${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`)
    .auth(conta.token, { type: 'bearer' });
  const conceder = (conta: Conta, vinculoId: string, tipo: string, id: string, body: object = {}) => request(app.getHttpServer())
    .put(`${rota}/aluno/${vinculoId}/compartilhamentos/itens/${tipo}/${id}`).auth(conta.token, { type: 'bearer' }).send(body);
  const revogar = (conta: Conta, vinculoId: string, tipo: string, id: string) => request(app.getHttpServer())
    .delete(`${rota}/aluno/${vinculoId}/compartilhamentos/itens/${tipo}/${id}`).auth(conta.token, { type: 'bearer' });
  const listar = (conta: Conta, vinculoId: string, cursor?: string) => request(app.getHttpServer())
    .get(`${rota}/personal/${vinculoId}/compartilhamentos/itens${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`)
    .auth(conta.token, { type: 'bearer' });
  const lerAvaliacao = (conta: Conta, vinculoId: string, id: string) => request(app.getHttpServer())
    .get(`${rota}/personal/${vinculoId}/compartilhamentos/itens/avaliacoes/${id}`).auth(conta.token, { type: 'bearer' });
  const abrirFoto = (conta: Conta, vinculoId: string, id: string) => request(app.getHttpServer())
    .get(`${rota}/personal/${vinculoId}/compartilhamentos/itens/fotos/${id}`).auth(conta.token, { type: 'bearer' })
    .buffer(true).parse(binario);
  const corrigir = (titular: Conta, vinculoId: string, id: string, revisaoBase: number, objetivos: string) => request(app.getHttpServer())
    .post(`${avaliacoes(vinculoId)}/${id}/corrigir`).auth(titular.token, { type: 'bearer' })
    .send({ revisaoBase, tentativaId: randomUUID(), objetivos, pesoKg: 71 });

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = modulo.createNestApplication(); app.useGlobalPipes(buildValidationPipe()); app.setGlobalPrefix('api/v1'); await app.init();
    prisma = app.get(PrismaService);
    aluno = await criarConta('Aluna'); outroAluno = await criarConta('Outra aluna');
    personal = await criarConta('Personal de origem', true); outroPersonal = await criarConta('Personal destinatário', true);
    vinculoOrigem = await criarVinculo(personal, aluno);
    vinculoDestino = await criarVinculo(outroPersonal, aluno);
    vinculoOutroAluno = await criarVinculo(personal, outroAluno);
    const a = await criarAvaliacao(personal, vinculoOrigem, '2026-03-10', [pngA]);
    const b = await criarAvaliacao(personal, vinculoOrigem, '2026-04-10', [pngB]);
    const r = await criarAvaliacao(personal, vinculoOrigem, '2026-05-10', [], false);
    const o = await criarAvaliacao(personal, vinculoOutroAluno, '2026-03-11', [pngA]);
    avaliacaoA = a.id; fotoA = a.fotoIds[0]; avaliacaoB = b.id; fotoB = b.fotoIds[0];
    rascunho = r.id; avaliacaoOutroAluno = o.id; fotoOutroAluno = o.fotoIds[0];
  });

  afterAll(async () => {
    if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app?.close();
  });

  it('lista só as avaliações publicadas do próprio aluno e altera um item por vez', async () => {
    const pagina = await opcoes(aluno, vinculoDestino).expect(200).expect('Cache-Control', 'no-store');
    expect(pagina.body.itens.map((item: { id: string }) => item.id)).toEqual([avaliacaoB, avaliacaoA]);
    expect(pagina.body.itens[1]).toEqual({
      id: avaliacaoA, data: '2026-03-10', revisaoAtual: 1, revisaoCompartilhada: null,
      fotos: [{ id: fotoA, tipo: 'image/png', tamanho: pngA.length, compartilhada: false }],
    });
    expect(JSON.stringify(pagina.body)).not.toContain(rascunho);
    expect(JSON.stringify(pagina.body)).not.toContain(avaliacaoOutroAluno);

    await listar(outroPersonal, vinculoDestino).expect(200, { itens: [], proximoCursor: null });
    await conceder(aluno, vinculoDestino, 'foto', fotoA).expect(200, { tipo: 'foto', id: fotoA, compartilhado: true, revisao: null })
      .expect('Cache-Control', 'no-store');
    await conceder(aluno, vinculoDestino, 'foto', fotoA).expect(200, { tipo: 'foto', id: fotoA, compartilhado: true, revisao: null });
    const depois = await opcoes(aluno, vinculoDestino).expect(200);
    expect(depois.body.itens[1]).toMatchObject({ revisaoCompartilhada: null, fotos: [{ id: fotoA, compartilhada: true }] });
    expect(depois.body.itens[0]).toMatchObject({ revisaoCompartilhada: null, fotos: [{ id: fotoB, compartilhada: false }] });
  });

  it('foto concedida libera só aquele binário, com cabeçalhos privados, sem payload nem histórico', async () => {
    const lista = await listar(outroPersonal, vinculoDestino).expect(200).expect('Cache-Control', 'no-store');
    expect(lista.body.itens).toEqual([{
      tipo: 'foto', id: fotoA, concedidoEm: expect.any(String), data: '2026-03-10', revisao: null, formato: 'image/png', tamanho: pngA.length,
    }]);
    const foto = await abrirFoto(outroPersonal, vinculoDestino, fotoA).expect(200)
      .expect('Content-Type', 'image/png').expect('Cache-Control', 'private, no-store').expect('X-Content-Type-Options', 'nosniff');
    expect(foto.body).toEqual(pngA);
    await abrirFoto(outroPersonal, vinculoDestino, fotoB).expect(404);
    await lerAvaliacao(outroPersonal, vinculoDestino, avaliacaoA).expect(404);
    await request(app.getHttpServer()).get(`${avaliacoes(vinculoOrigem)}/consulta/personal/${avaliacaoA}/historico`)
      .auth(outroPersonal.token, { type: 'bearer' }).expect(404);
    await request(app.getHttpServer()).get(`${avaliacoes(vinculoOrigem)}/consulta/personal/${avaliacaoA}/fotos/${fotoB}`)
      .auth(outroPersonal.token, { type: 'bearer' }).expect(404);
  });

  it('avaliação concedida fixa a revisão publicada e uma correção posterior não expande a versão concedida', async () => {
    await conceder(aluno, vinculoDestino, 'avaliacao', avaliacaoA, {}).expect(400);
    await conceder(aluno, vinculoDestino, 'avaliacao', avaliacaoA, { revisao: 2 }).expect(409);
    await conceder(aluno, vinculoDestino, 'avaliacao', avaliacaoA, { revisao: 1 })
      .expect(200, { tipo: 'avaliacao', id: avaliacaoA, compartilhado: true, revisao: 1 });
    const v1 = await lerAvaliacao(outroPersonal, vinculoDestino, avaliacaoA).expect(200).expect('Cache-Control', 'no-store');
    expect(v1.body).toEqual({
      id: avaliacaoA, revisao: 1, data: '2026-03-10', objetivos: 'Objetivo 2026-03-10', pesoKg: 70,
      circunferencias: [], testes: [], publicadaEm: expect.any(String),
    });

    await corrigir(personal, vinculoOrigem, avaliacaoA, 1, 'Objetivo corrigido').expect(200);
    const ainda = await lerAvaliacao(outroPersonal, vinculoDestino, avaliacaoA).expect(200);
    expect(ainda.body).toMatchObject({ revisao: 1, objetivos: 'Objetivo 2026-03-10', pesoKg: 70 });
    expect(ainda.body).not.toHaveProperty('fotos');
    const opcao = (await opcoes(aluno, vinculoDestino).expect(200)).body.itens[1];
    expect(opcao).toMatchObject({ id: avaliacaoA, revisaoAtual: 2, revisaoCompartilhada: 1 });

    // Confirmar de novo a revisão antiga, já superada pela correção, é recusado sem mexer na concessão vigente.
    await conceder(aluno, vinculoDestino, 'avaliacao', avaliacaoA, { revisao: 1 }).expect(409);
    const depoisDoConflito = await lerAvaliacao(outroPersonal, vinculoDestino, avaliacaoA).expect(200);
    expect(depoisDoConflito.body).toMatchObject({ revisao: 1, objetivos: 'Objetivo 2026-03-10' });
    expect((await opcoes(aluno, vinculoDestino).expect(200)).body.itens[1]).toMatchObject({ revisaoAtual: 2, revisaoCompartilhada: 1 });
    // Num vínculo sem concessão, a revisão antiga também não cria concessão nova.
    await conceder(aluno, vinculoOrigem, 'avaliacao', avaliacaoA, { revisao: 1 }).expect(409);
    await lerAvaliacao(personal, vinculoOrigem, avaliacaoA).expect(404);

    await conceder(aluno, vinculoDestino, 'avaliacao', avaliacaoA, { revisao: 2 })
      .expect(200, { tipo: 'avaliacao', id: avaliacaoA, compartilhado: true, revisao: 2 });
    const v2 = await lerAvaliacao(outroPersonal, vinculoDestino, avaliacaoA).expect(200);
    expect(v2.body).toMatchObject({ revisao: 2, objetivos: 'Objetivo corrigido', pesoKg: 71 });
    const lista = await listar(outroPersonal, vinculoDestino).expect(200);
    expect(lista.body.itens).toEqual(expect.arrayContaining([
      { tipo: 'avaliacao', id: avaliacaoA, concedidoEm: expect.any(String), data: '2026-03-10', revisao: 2, formato: null, tamanho: null },
    ]));
    // A leitura original do aluno e do personal de origem segue igual.
    const original = await request(app.getHttpServer()).get(`${avaliacoes(vinculoOrigem)}/consulta/aluno`)
      .auth(aluno.token, { type: 'bearer' }).expect(200);
    expect(original.body.find((item: { id: string }) => item.id === avaliacaoA)).toMatchObject({ revisao: 2, fotos: [{ id: fotoA }] });
    await request(app.getHttpServer()).get(`${avaliacoes(vinculoOrigem)}/consulta/personal/${avaliacaoA}/historico`)
      .auth(personal.token, { type: 'bearer' }).expect(200);
  });

  it('nega rascunho, IDs cruzados, tipos trocados, entradas inválidas e itens de outro aluno', async () => {
    await conceder(aluno, vinculoDestino, 'avaliacao', rascunho, { revisao: 1 }).expect(404);
    await conceder(aluno, vinculoDestino, 'avaliacao', avaliacaoOutroAluno, { revisao: 1 }).expect(404);
    await conceder(aluno, vinculoDestino, 'foto', fotoOutroAluno).expect(404);
    await conceder(aluno, vinculoDestino, 'foto', avaliacaoB).expect(404);
    await conceder(aluno, vinculoDestino, 'avaliacao', fotoB, { revisao: 1 }).expect(404);
    await conceder(aluno, vinculoDestino, 'video', fotoB).expect(400);
    await conceder(aluno, vinculoDestino, 'foto', 'nao-e-uuid').expect(400);
    await conceder(outroAluno, vinculoDestino, 'foto', fotoB).expect(404);
    await revogar(outroAluno, vinculoDestino, 'foto', fotoA).expect(404);
    await conceder(outroAluno, vinculoOutroAluno, 'foto', fotoA).expect(404);
    await opcoes(outroAluno, vinculoDestino).expect(404);
    await opcoes(aluno, vinculoDestino, 'lixo').expect(400);
    await listar(outroPersonal, vinculoDestino, 'lixo').expect(400);
    await listar(personal, vinculoDestino).expect(404);
    await abrirFoto(personal, vinculoOutroAluno, fotoA).expect(404);
    await lerAvaliacao(personal, vinculoOutroAluno, avaliacaoA).expect(404);
    // O aluno pode compartilhar o item recebido em outro vínculo de origem (inclusive de volta ao próprio vínculo).
    await conceder(aluno, vinculoOrigem, 'foto', fotoB).expect(200);
    await abrirFoto(personal, vinculoOrigem, fotoB).expect(200);
    await revogar(aluno, vinculoOrigem, 'foto', fotoB).expect(200, { tipo: 'foto', id: fotoB, compartilhado: false, revisao: null });
    await abrirFoto(personal, vinculoOrigem, fotoB).expect(404);
  });

  it('revogação nega o ID copiado e cada vínculo destinatário segue só as próprias concessões', async () => {
    const terceiro = await criarConta('Terceiro personal', true);
    const vinculoTerceiro = await criarVinculo(terceiro, aluno);
    await conceder(aluno, vinculoTerceiro, 'foto', fotoA).expect(200);
    await abrirFoto(terceiro, vinculoTerceiro, fotoA).expect(200);
    await lerAvaliacao(terceiro, vinculoTerceiro, avaliacaoA).expect(404);

    await revogar(aluno, vinculoDestino, 'foto', fotoA).expect(200, { tipo: 'foto', id: fotoA, compartilhado: false, revisao: null });
    await revogar(aluno, vinculoDestino, 'foto', fotoA).expect(200, { tipo: 'foto', id: fotoA, compartilhado: false, revisao: null });
    await abrirFoto(outroPersonal, vinculoDestino, fotoA).expect(404);
    await abrirFoto(terceiro, vinculoTerceiro, fotoA).expect(200);
    await lerAvaliacao(outroPersonal, vinculoDestino, avaliacaoA).expect(200);
    await revogar(aluno, vinculoDestino, 'avaliacao', avaliacaoA).expect(200, { tipo: 'avaliacao', id: avaliacaoA, compartilhado: false, revisao: null });
    await lerAvaliacao(outroPersonal, vinculoDestino, avaliacaoA).expect(404);
    await listar(outroPersonal, vinculoDestino).expect(200, { itens: [], proximoCursor: null });
    // O personal de origem preserva o acesso original da #92 mesmo após a revogação no destinatário.
    await request(app.getHttpServer()).get(`${avaliacoes(vinculoOrigem)}/consulta/personal/${avaliacaoA}/fotos/${fotoA}`)
      .auth(personal.token, { type: 'bearer' }).expect(200);

    // Só uma autorização nova restaura a leitura.
    await conceder(aluno, vinculoDestino, 'foto', fotoA).expect(200);
    await abrirFoto(outroPersonal, vinculoDestino, fotoA).expect(200);
  });

  it('pagina as opções e a lista do personal com cursores válidos', async () => {
    for (let i = 0; i < 21; i++) {
      const item = await criarAvaliacao(personal, vinculoOrigem, `2025-01-${String(i + 1).padStart(2, '0')}`, []);
      await conceder(aluno, vinculoDestino, 'avaliacao', item.id, { revisao: 1 }).expect(200);
    }
    const primeira = await opcoes(aluno, vinculoDestino).expect(200);
    expect(primeira.body.itens).toHaveLength(20);
    const segunda = await opcoes(aluno, vinculoDestino, primeira.body.proximoCursor).expect(200);
    expect(segunda.body.proximoCursor).toBeNull();
    const ids = [...primeira.body.itens, ...segunda.body.itens].map((item: { id: string }) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(23);

    const listaA = await listar(outroPersonal, vinculoDestino).expect(200);
    expect(listaA.body.itens).toHaveLength(20);
    const listaB = await listar(outroPersonal, vinculoDestino, listaA.body.proximoCursor).expect(200);
    const todos = [...listaA.body.itens, ...listaB.body.itens];
    expect(new Set(todos.map((item: { id: string }) => item.id)).size).toBe(22);
    expect(listaB.body.proximoCursor).toBeNull();
  });

  it('serializa a consulta com revogação e encerramento em andamento', async () => {
    let liberar!: () => void;
    const segurar = new Promise<void>((resolve) => { liberar = resolve; });
    const revogacaoAberta = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM vinculos_acompanhamento WHERE id = ${vinculoDestino} FOR NO KEY UPDATE`;
      await tx.compartilhamentoFoto.updateMany({ where: { vinculoId: vinculoDestino, fotoId: fotoA }, data: { revogadoEm: new Date() } });
      await segurar;
    }, { timeout: 20_000 });
    await new Promise((resolve) => setTimeout(resolve, 100));
    let concluida = false;
    const leitura = abrirFoto(outroPersonal, vinculoDestino, fotoA).then((resposta) => { concluida = true; return resposta; });
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(concluida).toBe(false);
    liberar();
    await revogacaoAberta;
    expect((await leitura).status).toBe(404);

    await conceder(aluno, vinculoDestino, 'foto', fotoA).expect(200);
    const disputa = await Promise.all([
      abrirFoto(outroPersonal, vinculoDestino, fotoA),
      revogar(aluno, vinculoDestino, 'foto', fotoA),
      abrirFoto(outroPersonal, vinculoDestino, fotoA),
    ]);
    // Duas leituras simultâneas da mesma conta: o limite de 1 transferência por conta (macro de dezembro, achado 1)
    // pode recusar uma delas com 429, nunca as duas.
    for (const resposta of [disputa[0], disputa[2]]) {
      expect([200, 404, 429]).toContain(resposta.status);
      if (resposta.status === 200) expect(resposta.body).toEqual(pngA);
    }
    expect([disputa[0].status, disputa[2].status].filter((status) => status === 429).length).toBeLessThan(2);
    expect(disputa[1].status).toBe(200);
    await abrirFoto(outroPersonal, vinculoDestino, fotoA).expect(404);

    await conceder(aluno, vinculoDestino, 'foto', fotoA).expect(200);
    const [leituraFinal, encerramento] = await Promise.all([
      abrirFoto(outroPersonal, vinculoDestino, fotoA),
      request(app.getHttpServer()).post(`${rota}/aluno/${vinculoDestino}/encerrar`).auth(aluno.token, { type: 'bearer' }),
    ]);
    expect([200, 404]).toContain(leituraFinal.status);
    expect(encerramento.status).toBe(200);
    await abrirFoto(outroPersonal, vinculoDestino, fotoA).expect(404);
    await lerAvaliacao(outroPersonal, vinculoDestino, avaliacaoA).expect(404);
    await listar(outroPersonal, vinculoDestino).expect(404);
    await conceder(aluno, vinculoDestino, 'foto', fotoB).expect(404);

    // Um vínculo novo com o mesmo personal não herda concessões antigas.
    const reaberto = await criarVinculo(outroPersonal, aluno);
    await listar(outroPersonal, reaberto).expect(200, { itens: [], proximoCursor: null });
    await abrirFoto(outroPersonal, reaberto, fotoA).expect(404);
    await conceder(aluno, reaberto, 'foto', fotoA).expect(200);
    await abrirFoto(outroPersonal, reaberto, fotoA).expect(200);

    await prisma.liberacaoPilotoProfissional.updateMany({ where: { userId: outroPersonal.id, revogadoEm: null }, data: { revogadoPor: 'fixture', revogadoEm: new Date() } });
    await abrirFoto(outroPersonal, reaberto, fotoA).expect(403);
    await listar(outroPersonal, reaberto).expect(403);
  });

  it('documenta as operações autenticadas com schemas distintos', () => {
    const { paths, components } = SwaggerModule.createDocument(app, new DocumentBuilder().addBearerAuth().build());
    const opcoesPath = paths[`${rota}/aluno/{id}/compartilhamentos/itens`].get;
    const itemPath = paths[`${rota}/aluno/{id}/compartilhamentos/itens/{tipo}/{itemId}`];
    const listaPath = paths[`${rota}/personal/{id}/compartilhamentos/itens`].get;
    const avaliacaoPath = paths[`${rota}/personal/{id}/compartilhamentos/itens/avaliacoes/{avaliacaoId}`].get;
    const fotoPath = paths[`${rota}/personal/{id}/compartilhamentos/itens/fotos/{fotoId}`].get;
    for (const operacao of [opcoesPath, itemPath.put, itemPath.delete, listaPath, avaliacaoPath, fotoPath]) {
      expect(operacao?.security).toEqual([{ bearer: [] }]);
      expect(operacao?.responses['401']).toBeDefined();
      expect(operacao?.responses['404']).toBeDefined();
    }
    const json = (ref: string) => ({ content: { 'application/json': { schema: { $ref: `#/components/schemas/${ref}` } } } });
    expect(opcoesPath?.responses['200']).toMatchObject(json('PaginaItensCompartilhaveisDto'));
    expect(itemPath.put?.responses['200']).toMatchObject(json('EstadoItemCompartilhadoDto'));
    expect(itemPath.delete?.responses['200']).toMatchObject(json('EstadoItemCompartilhadoDto'));
    expect(itemPath.put?.responses['409']).toBeDefined();
    expect(listaPath?.responses['200']).toMatchObject(json('PaginaItensCompartilhadosDto'));
    expect(avaliacaoPath?.responses['200']).toMatchObject(json('AvaliacaoCompartilhadaDto'));
    expect(fotoPath?.responses['200']).toMatchObject({ content: {
      'image/jpeg': { schema: { type: 'string', format: 'binary' } }, 'image/png': { schema: { type: 'string', format: 'binary' } },
    } });
    const avaliacao = components?.schemas?.AvaliacaoCompartilhadaDto as { properties: Record<string, unknown> };
    expect(Object.keys(avaliacao.properties)).not.toEqual(expect.arrayContaining(['fotos']));
  });
});
