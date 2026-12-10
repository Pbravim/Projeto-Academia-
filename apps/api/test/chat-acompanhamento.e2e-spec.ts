import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = 'chat-e2e-' + 'x'.repeat(32);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const prefixo = `chat-${randomUUID()}`;
const rota = '/api/v1/chat-acompanhamento';
interface Conta { id: string; token: string }

describe('Conversa de acompanhamento (HTTP e PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let aluno: Conta;
  let personal: Conta;
  let outraPersonal: Conta;
  let vinculo: string;
  let outroVinculo: string;

  const get = (conta: Conta, path: string) => request(app.getHttpServer()).get(`${rota}${path}`).auth(conta.token, { type: 'bearer' });
  const post = (conta: Conta, path: string, body: object) =>
    request(app.getHttpServer()).post(`${rota}${path}`).auth(conta.token, { type: 'bearer' }).send(body);
  const encerrar = (conta: Conta, papel: string, id: string) => request(app.getHttpServer())
    .post(`/api/v1/vinculos-acompanhamento/${papel}/${id}/encerrar`).auth(conta.token, { type: 'bearer' });

  async function criarConta(nome: string, habilitado = false): Promise<Conta> {
    const user = await prisma.user.create({ data: {
      name: nome, email: `${prefixo}-${randomUUID()}@example.test`, password: randomUUID(),
      cadastroProfissional: habilitado ? { create: {
        nome, estado: 'APROVADO', numeroRegistro: '123G', conselhoRegional: 'CREF',
        aprovadoEm: new Date(), revisadoEm: new Date(), revisorId: 'revisor-e2e', validadeCip: new Date('2099-12-31'),
      } } : undefined,
      liberacoesPilotoProfissional: habilitado ? { create: { concedidoEm: new Date(), concedidoPor: 'operador-e2e' } } : undefined,
    } });
    const token = app.get(JwtService).sign({ sub: user.id, email: user.email }, { secret: process.env.JWT_ACCESS_SECRET });
    return { id: user.id, token };
  }

  async function vincular(profissional: Conta) {
    return (await prisma.vinculoAcompanhamento.create({
      data: { alunoId: aluno.id, personalId: profissional.id, iniciadoEm: new Date() },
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

  beforeEach(async () => {
    aluno = await criarConta('Aluno');
    personal = await criarConta('Personal', true);
    outraPersonal = await criarConta('Outra personal', true);
    vinculo = await vincular(personal);
    outroVinculo = await vincular(outraPersonal);
  });

  afterEach(async () => {
    await prisma?.user.deleteMany({ where: { email: { startsWith: prefixo } } });
  });

  afterAll(async () => {
    await app?.close();
  });

  it('isola cada vínculo e conserva uma mensagem quando o cliente repete o envio', async () => {
    const comoAluno = `/aluno/${vinculo}`;
    const comoPersonal = `/personal/${vinculo}`;
    const dados = { tentativaId: randomUUID(), texto: '  Bom dia! 🏋️\nPosso falar sobre a ficha?  ' };
    await request(app.getHttpServer()).get(`${rota}${comoAluno}`).expect(401);
    await get(aluno, comoAluno).expect('Cache-Control', 'no-store').expect(200, {
      estado: 'ativo', podeEnviar: true, mensagens: [], anterior: null,
    });
    await post(aluno, comoAluno, { ...dados, texto: '   ' }).expect(400);
    await post(aluno, comoAluno, { ...dados, texto: 'a'.repeat(2001) }).expect(400);
    await post(aluno, comoAluno, { ...dados, texto: 'a\0b' }).expect(400);
    await post(aluno, comoAluno, { ...dados, autor: 'personal' }).expect(400);
    const [resposta, repetida] = await Promise.all([
      post(aluno, comoAluno, dados).expect('Cache-Control', 'no-store').expect(200),
      post(aluno, comoAluno, dados).expect(200),
    ]);
    expect(repetida.body).toEqual(resposta.body);
    expect(resposta.body).toMatchObject({ autor: 'aluno', texto: dados.texto.trim() });
    await post(aluno, comoAluno, { ...dados, texto: 'Outro conteúdo' }).expect(409);

    const respostaPersonal = await post(personal, comoPersonal, { ...dados, texto: 'Claro, vamos conversar.' }).expect(200);
    const conversa = [resposta.body, respostaPersonal.body];
    await get(personal, comoPersonal).expect(200, { estado: 'ativo', podeEnviar: true, mensagens: conversa, anterior: null });
    await get(aluno, comoAluno).expect(200, { estado: 'ativo', podeEnviar: true, mensagens: conversa, anterior: null });
    await get(outraPersonal, comoPersonal).expect(404);
    await get(outraPersonal, comoAluno).expect(404);
    await post(outraPersonal, comoPersonal, dados).expect(404);
    await get(outraPersonal, `/personal/${outroVinculo}`).expect(200, { estado: 'ativo', podeEnviar: true, mensagens: [], anterior: null });
    await get(aluno, `/aluno/${outroVinculo}?anterior=${resposta.body.id}`).expect(404);

    await encerrar(aluno, 'aluno', vinculo).expect(200);
    await post(aluno, comoAluno, dados).expect(409).expect(({ body }) => expect(body.code).toBe('VINCULO_ENCERRADO'));
    await post(personal, comoPersonal, dados).expect(404);
    await get(personal, comoPersonal).expect(404);
    const historico = { estado: 'encerrado', podeEnviar: false, mensagens: conversa, anterior: null };
    await get(aluno, comoAluno).expect(200, historico);
    await get(aluno, '/historicos').expect(200, []);

    await prisma.user.delete({ where: { id: personal.id } });
    await get(aluno, '/historicos').expect(200).expect(({ body }) => expect(body).toEqual([
      { vinculoId: vinculo, nomePersonal: 'Personal', iniciadoEm: expect.any(String) },
    ]));
    await get(aluno, comoAluno).expect(200, historico);
    await get(outraPersonal, '/historicos').expect(200, []);
    await get(outraPersonal, comoAluno).expect(404);
  });

  it('pagina o histórico sem perdas e permite só leitura para o personal com CREF vencido', async () => {
    const rotaAluno = `/aluno/${outroVinculo}`;
    const primeira = await post(aluno, rotaAluno, { tentativaId: randomUUID(), texto: 'Primeira' }).expect(200);
    const timestamp = new Date(Date.parse(primeira.body.enviadaEm) + 1000);
    await prisma.mensagemAcompanhamento.createMany({ data: Array.from({ length: 51 }, (_, i) => ({
      vinculoId: outroVinculo, autor: 'aluno', tentativaId: randomUUID(), texto: `Continuação ${i}`, enviadaEm: timestamp,
    })) });
    const recente = (await get(aluno, rotaAluno).expect(200)).body;
    const antiga = (await get(aluno, `${rotaAluno}?anterior=${recente.anterior}`).expect(200)).body;
    expect(recente.mensagens).toHaveLength(50);
    expect(recente.anterior).toBe(recente.mensagens[0].id);
    expect(antiga.mensagens).toHaveLength(2);
    expect(antiga.mensagens[0]).toEqual(primeira.body);
    expect(antiga.anterior).toBeNull();
    expect(new Set([...antiga.mensagens, ...recente.mensagens].map((mensagem) => mensagem.id)).size).toBe(52);

    await prisma.cadastroProfissional.update({
      where: { userId: outraPersonal.id }, data: { validadeCip: new Date('2020-01-01') },
    });
    const rotaPersonal = `/personal/${outroVinculo}`;
    await get(outraPersonal, rotaPersonal).expect(200, { ...recente, podeEnviar: false });
    await post(outraPersonal, rotaPersonal, { tentativaId: randomUUID(), texto: 'Bloqueada' }).expect(403);
    await prisma.user.delete({ where: { id: aluno.id } });
    expect(await prisma.conversaAcompanhamento.count({ where: { alunoId: aluno.id } })).toBe(0);
    await get(aluno, rotaAluno).expect(401);
  });

  it('remove o conteúdo para as duas partes, preserva cursor e recusa autor alheio e mensagem vencida', async () => {
    const rotaAluno = `/aluno/${vinculo}`;
    const rotaPersonal = `/personal/${vinculo}`;
    const conteudo = 'Conteúdo privado de teste';
    const tentativa = randomUUID();
    const enviada = await post(aluno, rotaAluno, { tentativaId: tentativa, texto: conteudo }).expect(200);
    const path = `/aluno/${vinculo}/mensagens/${enviada.body.id}`;
    const removida = await request(app.getHttpServer()).delete(`${rota}${path}`).auth(aluno.token, { type: 'bearer' })
      .expect('Cache-Control', 'no-store').expect(200);
    expect(removida.body).toMatchObject({ id: enviada.body.id, texto: 'Mensagem removida', removidaEm: expect.any(String) });
    await request(app.getHttpServer()).delete(`${rota}${path}`).auth(aluno.token, { type: 'bearer' }).expect(200, removida.body);
    expect(await prisma.mensagemAcompanhamento.findUniqueOrThrow({ where: { id: enviada.body.id } })).toMatchObject({ texto: '', removidaEm: expect.any(Date) });
    await get(aluno, rotaAluno).expect(200).expect(({ body }) => {
      expect(body.mensagens).toContainEqual(removida.body);
      expect(JSON.stringify(body)).not.toContain(conteudo);
    });
    await get(personal, rotaPersonal).expect(200).expect(({ body }) => expect(body.mensagens).toContainEqual(removida.body));
    await post(aluno, rotaAluno, { tentativaId: tentativa, texto: conteudo }).expect(200).expect(removida.body);
    await request(app.getHttpServer()).delete(`${rota}/personal/${vinculo}/mensagens/${enviada.body.id}`)
      .auth(personal.token, { type: 'bearer' }).expect(404);
    await get(aluno, `${rotaAluno}?anterior=${enviada.body.id}`).expect(200).expect(({ body }) => expect(body.mensagens).toEqual([]));

    const enviadaPeloPersonal = await post(personal, rotaPersonal, { tentativaId: randomUUID(), texto: 'Texto privado inventado pelo personal' }).expect(200);
    await request(app.getHttpServer()).delete(`${rota}/personal/${vinculo}/mensagens/${enviadaPeloPersonal.body.id}`)
      .auth(personal.token, { type: 'bearer' }).expect(200).expect(({ body }) => {
        expect(body.texto).toBe('Mensagem removida');
        expect(JSON.stringify(body)).not.toContain('Texto privado inventado pelo personal');
      });
    await get(aluno, rotaAluno).expect(200).expect(({ body }) => expect(body.mensagens).toContainEqual(expect.objectContaining({ id: enviadaPeloPersonal.body.id, texto: 'Mensagem removida' })));

    const vencida = await post(aluno, rotaAluno, { tentativaId: randomUUID(), texto: 'Outra mensagem de teste' }).expect(200);
    await prisma.mensagemAcompanhamento.update({ where: { id: vencida.body.id }, data: { enviadaEm: new Date(Date.now() - 16 * 60_000) } });
    await request(app.getHttpServer()).delete(`${rota}/aluno/${vinculo}/mensagens/${vencida.body.id}`)
      .auth(aluno.token, { type: 'bearer' }).expect(409).expect(({ body }) => expect(body.code).toBe('JANELA_REMOVER_EXPIRADA'));

    const encerrado = await post(aluno, rotaAluno, { tentativaId: randomUUID(), texto: 'Mensagem de vínculo ativo' }).expect(200);
    await encerrar(aluno, 'aluno', vinculo).expect(200);
    await request(app.getHttpServer()).delete(`${rota}/aluno/${vinculo}/mensagens/${encerrado.body.id}`)
      .auth(aluno.token, { type: 'bearer' }).expect(409).expect(({ body }) => expect(body.code).toBe('VINCULO_ENCERRADO'));
  });

  it('reassocia a instalação à conta autenticada seguinte e protege revogação por titular', async () => {
    const instalacaoId = randomUUID();
    const token = `ExponentPushToken[${randomUUID().replaceAll('-', '')}]`;
    const rotaDispositivo = `/dispositivos/${instalacaoId}`;
    await request(app.getHttpServer()).put(`${rota}${rotaDispositivo}`).auth(aluno.token, { type: 'bearer' }).send({ token: 'valor inventado inválido' }).expect(400);
    await request(app.getHttpServer()).put(`${rota}${rotaDispositivo}`).auth(aluno.token, { type: 'bearer' }).send({ token }).expect(204);
    await request(app.getHttpServer()).put(`${rota}${rotaDispositivo}`).auth(personal.token, { type: 'bearer' }).send({ token }).expect(204);
    await expect(prisma.pushDispositivo.findUniqueOrThrow({ where: { instalacaoId } })).resolves.toMatchObject({ contaId: personal.id, token });
    await request(app.getHttpServer()).delete(`${rota}${rotaDispositivo}`).auth(aluno.token, { type: 'bearer' }).expect(204);
    await expect(prisma.pushDispositivo.findUniqueOrThrow({ where: { instalacaoId } })).resolves.toMatchObject({ contaId: personal.id });
    await request(app.getHttpServer()).delete(`${rota}${rotaDispositivo}`).auth(personal.token, { type: 'bearer' }).expect(204);
    await expect(prisma.pushDispositivo.findUnique({ where: { instalacaoId } })).resolves.toBeNull();
  });
});
