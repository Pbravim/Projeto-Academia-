import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = 'objetivo-acesso-e2e-' + 'x'.repeat(32);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const prefixo = `objetivo-acesso-${randomUUID()}`;
const supino = `${prefixo}-supino`;
const completos = { objetivo: 'Ganhar força no supino', vigenciaInicio: '2027-01-05', vigenciaFim: '2027-02-01' };

describe('Objetivo e período da ficha: quem pode publicar (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let personal: string;
  let aluno: string;
  let outroPersonal: string;
  let vinculoId: string;

  const criarConta = async (nome: string, profissional: boolean) => {
    const conta = await prisma.user.create({ data: {
      email: `${prefixo}-${nome}@example.test`, password: randomUUID(), name: nome,
      ...(profissional ? {
        cadastroProfissional: { create: {
          nome: 'Personal CREF', estado: 'APROVADO' as const, numeroRegistro: '123G', conselhoRegional: 'CREF',
          aprovadoEm: new Date(), revisadoEm: new Date(), revisorId: 'revisor-e2e', validadeCip: new Date('2099-12-31'),
        } },
        liberacoesPilotoProfissional: { create: { concedidoEm: new Date(), concedidoPor: 'operador-e2e' } },
      } : {}),
    } });
    return { id: conta.id, token: app.get(JwtService).sign({ sub: conta.id, email: conta.email }, { secret: process.env.JWT_ACCESS_SECRET }) };
  };
  const post = (token: string, path: string, corpo: object) =>
    request(app.getHttpServer()).post(`/api/v1/prescricoes${path}`).auth(token, { type: 'bearer' }).send(corpo);

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = modulo.createNestApplication();
    app.useGlobalPipes(buildValidationPipe());
    app.setGlobalPrefix('api/v1');
    await app.init();
    prisma = app.get(PrismaService);
    const [titular, destinatario, outro] = [await criarConta('personal', true), await criarConta('aluno', false), await criarConta('outro', true)];
    [personal, aluno, outroPersonal] = [titular.token, destinatario.token, outro.token];
    vinculoId = (await prisma.vinculoAcompanhamento.create({ data: { personalId: titular.id, alunoId: destinatario.id, iniciadoEm: new Date() } })).id;
    await prisma.exercise.create({ data: {
      id: supino, name: supino, normalizedName: supino, category: 'Teste', groupMuscle: 'Teste', createdAt: '2026-01-01', updatedAt: '2026-01-01', isCustom: false,
    } });
  });

  afterAll(async () => {
    await prisma?.exercise.deleteMany({ where: { id: supino } });
    await prisma?.user.deleteMany({ where: { email: { startsWith: prefixo } } });
    await app?.close();
  });

  it('o aluno da ficha e outro personal não publicam nem mudam objetivo e período', async () => {
    const id = randomUUID();
    const conteudo = { nome: 'Treino A', exercicioIds: [supino] };
    await post(personal, '', { ...conteudo, ...completos, id, vinculoId }).expect(200);

    for (const intruso of [aluno, outroPersonal]) {
      const nova = randomUUID();
      const { status } = await post(intruso, '', { ...conteudo, ...completos, id: nova, vinculoId });
      expect([403, 404]).toContain(status);
      expect(await prisma.prescricao.findUnique({ where: { id: nova } })).toBeNull();
      await post(intruso, `/${id}/versoes`, { ...conteudo, objetivo: 'Trocado', vigenciaInicio: null, vigenciaFim: null, versaoBase: 1 }).expect(404);
    }

    const versoes = await prisma.versaoPrescricao.findMany({ where: { prescricaoId: id }, select: { numero: true, objetivo: true } });
    expect(versoes).toEqual([{ numero: 1, objetivo: completos.objetivo }]);
    const lida = (token: string) => request(app.getHttpServer()).get(`/api/v1/prescricoes/${id}`).auth(token, { type: 'bearer' });
    expect((await lida(aluno).expect(200)).body).toMatchObject(completos);
    await lida(outroPersonal).expect(404);
  });
});
