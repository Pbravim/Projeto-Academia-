import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = 'objetivo-e2e-' + 'x'.repeat(32);
process.env.DATABASE_URL ||= 'postgresql://academia:academia@localhost:5433/academia_db';

const prefixo = `objetivo-${randomUUID()}`;
const supino = `${prefixo}-supino`;
const completos = { objetivo: 'Ganhar força no supino', vigenciaInicio: '2027-01-05', vigenciaFim: '2027-02-01' };

describe('Objetivo e período da ficha (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let personal: string;
  let aluno: string;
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
  const post = (path: string, corpo: object) =>
    request(app.getHttpServer()).post(`/api/v1/prescricoes${path}`).auth(personal, { type: 'bearer' }).send(corpo);
  const recebida = async (id: string) => (await request(app.getHttpServer()).get(`/api/v1/prescricoes/${id}`).auth(aluno, { type: 'bearer' }).expect(200)).body;

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = modulo.createNestApplication();
    app.useGlobalPipes(buildValidationPipe());
    app.setGlobalPrefix('api/v1');
    await app.init();
    prisma = app.get(PrismaService);
    const [titular, destinatario] = [await criarConta('personal', true), await criarConta('aluno', false)];
    [personal, aluno] = [titular.token, destinatario.token];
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

  it('acompanha a ficha por versões: publica, repete, mantém o que o app antigo não manda, altera e apaga', async () => {
    const id = randomUUID();
    const conteudo = { nome: 'Treino A', exercicioIds: [supino] };
    const primeira = { ...conteudo, ...completos, id, vinculoId };
    expect((await post('', primeira).expect(200)).body).toMatchObject({ versao: 1, ...completos });
    expect((await post('', primeira).expect(200)).body).toMatchObject({ versao: 1, ...completos });
    await post('', { ...primeira, objetivo: 'Outro' }).expect(409);
    expect(await recebida(id)).toMatchObject(completos);

    // App antigo: muda o nome sem conhecer os campos.
    expect((await post(`/${id}/versoes`, { ...conteudo, nome: 'Treino B', versaoBase: 1 }).expect(200)).body).toMatchObject({ versao: 2, nome: 'Treino B', ...completos });

    // Só o período muda: é versão nova, e repetir o pedido não cria outra.
    const estendida = { ...conteudo, nome: 'Treino B', vigenciaFim: '2027-03-01', versaoBase: 2 };
    expect((await post(`/${id}/versoes`, estendida).expect(200)).body).toMatchObject({ versao: 3, vigenciaFim: '2027-03-01' });
    expect((await post(`/${id}/versoes`, estendida).expect(200)).body).toMatchObject({ versao: 3 });
    await post(`/${id}/versoes`, { ...conteudo, vigenciaInicio: '2027-04-01', versaoBase: 3 }).expect(400);

    await post(`/${id}/versoes`, { ...conteudo, objetivo: null, vigenciaInicio: null, vigenciaFim: null, versaoBase: 3 }).expect(200);
    const limpa = await recebida(id);
    expect(limpa).toMatchObject({ versao: 4 });
    for (const campo of Object.keys(completos)) expect(limpa).not.toHaveProperty(campo);

    const gravadas = await prisma.versaoPrescricao.findMany({ where: { prescricaoId: id }, orderBy: { numero: 'asc' }, select: { objetivo: true, vigenciaFim: true } });
    expect(gravadas.map(({ objetivo, vigenciaFim }) => [objetivo, vigenciaFim?.toISOString().slice(0, 10)])).toEqual([
      [completos.objetivo, '2027-02-01'], [completos.objetivo, '2027-02-01'], [completos.objetivo, '2027-03-01'], [null, undefined],
    ]);
  });
});
