import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildValidationPipe } from '../src/validation';

process.env.JWT_ACCESS_SECRET = 'compartilhamento-e2e-' + 'x'.repeat(32);
process.env.DATABASE_URL ||= 'postgresql://postgres:postgres@127.0.0.1:55494/academia_094_test';

const rota = '/api/v1/vinculos-acompanhamento';
const prefixo = `compartilha-${randomUUID()}`;
interface Conta { id: string; token: string }

describe('Compartilhamento de sessões por período (PostgreSQL descartável)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let aluno: Conta;
  let outroAluno: Conta;
  let personal: Conta;
  let outroPersonal: Conta;
  let vinculo: string;
  let vinculoHistorico: string;
  let vinculoOutroAluno: string;
  let vinculoReaberto: string;
  const userIds: string[] = [];

  const criarConta = async (nome: string, profissional = false): Promise<Conta> => {
    const conta = await prisma.user.create({ data: {
      email: `${prefixo}-${randomUUID()}@example.test`, name: nome, password: randomUUID(),
      cadastroProfissional: profissional ? { create: {
        nome, estado: 'APROVADO', numeroRegistro: '1234', conselhoRegional: 'CREF', aprovadoEm: new Date(),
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

  const criarSessao = async (vinculoId: string, concluidaEm: string, ordem: number, incluirRegistro = true) => {
    const prescricaoId = randomUUID();
    const exercicioId = `exercicio-${ordem}`;
    await prisma.prescricao.create({ data: { id: prescricaoId, vinculoId, nomeAutor: `Autor ${ordem}` } });
    await prisma.versaoPrescricao.create({ data: {
      prescricaoId, numero: 1, nome: `Ficha ${ordem}`,
      exercicios: { create: [{ exercicioId, ordem: 0, nome: 'Agachamento', tipo: 'reps_load' }] },
    } });
    const instante = new Date(concluidaEm);
    const sessao = await prisma.sessaoPrescrita.create({ data: {
      id: randomUUID(), prescricaoId, versao: 1, iniciadaEm: new Date(instante.getTime() - 1_800_000), concluidaEm: instante,
      registros: incluirRegistro ? { create: [{ exercicioId, ordem: 0, repeticoes: 10, cargaKg: 30, duracaoSegundos: null }] } : undefined,
    } });
    return { sessao, prescricaoId, exercicioId };
  };

  const criarSessaoPendenteDeSincronizacao = async (vinculoId: string, concluidaEm: string, ordem: number) => {
    const prescricaoId = randomUUID();
    const exercicioId = `exercicio-${ordem}`;
    await prisma.prescricao.create({ data: { id: prescricaoId, vinculoId, nomeAutor: `Autor ${ordem}` } });
    await prisma.versaoPrescricao.create({ data: {
      prescricaoId, numero: 1, nome: `Ficha ${ordem}`,
      exercicios: { create: [{ exercicioId, ordem: 0, nome: 'Agachamento', tipo: 'reps_load' }] },
    } });
    const instante = new Date(concluidaEm);
    return {
      id: randomUUID(), prescricaoId, exercicioId,
      iniciadaEm: new Date(instante.getTime() - 1_800_000), concluidaEm: instante,
    };
  };

  const get = (conta: Conta, id: string, cursor?: string) => request(app.getHttpServer())
    .get(`${rota}/personal/${id}/compartilhamentos/sessoes${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`)
    .auth(conta.token, { type: 'bearer' });
  const post = (conta: Conta, id: string, body: object) => request(app.getHttpServer())
    .put(`${rota}/aluno/${id}/compartilhamentos/sessoes`).auth(conta.token, { type: 'bearer' }).send(body);
  const consultarConfiguracao = (conta: Conta, id: string) => request(app.getHttpServer())
    .get(`${rota}/aluno/${id}/compartilhamentos/sessoes`).auth(conta.token, { type: 'bearer' });
  const sincronizar = (alunoConta: Conta, prescricaoId: string, id: string, exercicioId: string, iniciadaEm: Date, concluidaEm: Date) => request(app.getHttpServer())
    .post(`/api/v1/prescricoes/${prescricaoId}/sessoes/sincronizar`).auth(alunoConta.token, { type: 'bearer' }).send({
      id, versao: 1, iniciadaEm: iniciadaEm.toISOString(), concluidaEm: concluidaEm.toISOString(),
      registros: [{ exercicioId, repeticoes: 10, cargaKg: 30 }],
    });
  const deletar = (conta: Conta, id: string) => request(app.getHttpServer())
    .delete(`${rota}/aluno/${id}/compartilhamentos/sessoes`).auth(conta.token, { type: 'bearer' });

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = modulo.createNestApplication(); app.useGlobalPipes(buildValidationPipe()); app.setGlobalPrefix('api/v1'); await app.init();
    prisma = app.get(PrismaService);
    aluno = await criarConta('Aluna'); outroAluno = await criarConta('Outra aluna');
    personal = await criarConta('Personal', true); outroPersonal = await criarConta('Outro personal', true);
    vinculo = await criarVinculo(personal, aluno);
    vinculoHistorico = await criarVinculo(outroPersonal, aluno);
    vinculoOutroAluno = await criarVinculo(personal, outroAluno);
  });

  afterAll(async () => {
    if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app?.close();
  });

  it('limita por aluno e período civil inclusivo, incluindo histórico de outro vínculo e sessão sincronizada depois', async () => {
    const semConcessao = await consultarConfiguracao(aluno, vinculo).expect(204).expect('Cache-Control', 'no-store');
    expect(semConcessao.text).toBe('');
    await deletar(aluno, vinculo).expect(204).expect('Cache-Control', 'no-store');
    await deletar(aluno, vinculo).expect(204).expect('Cache-Control', 'no-store');
    await get(personal, vinculo).expect(200).expect(({ body }) => expect(body).toMatchObject({ autorizado: false, periodo: null, sessoes: [] }));
    await post(aluno, vinculo, { inicio: '2026-03-08', fim: '2026-03-08', fuso: 'America/New_York' }).expect(200);
    await consultarConfiguracao(aluno, vinculo).expect(200).expect(({ body }) => expect(body).toMatchObject({ inicio: '2026-03-08', fim: '2026-03-08' }));
    const anteriorAoInicio = await criarSessao(vinculoHistorico, '2026-03-08T04:59:59.999Z', 1);
    const inicioInclusivo = await criarSessaoPendenteDeSincronizacao(vinculoHistorico, '2026-03-08T05:00:00.000Z', 2);
    const fimInclusivo = await criarSessao(vinculo, '2026-03-09T03:59:59.999Z', 3);
    const depoisDoFim = await criarSessao(vinculo, '2026-03-09T04:00:00.000Z', 4);
    const sessaoDeOutroAluno = await criarSessao(vinculoOutroAluno, '2026-03-08T12:00:00.000Z', 5);
    await sincronizar(aluno, inicioInclusivo.prescricaoId, inicioInclusivo.id, inicioInclusivo.exercicioId,
      inicioInclusivo.iniciadaEm, inicioInclusivo.concluidaEm).expect(200);
    const reenvio = await sincronizar(aluno, inicioInclusivo.prescricaoId, inicioInclusivo.id, inicioInclusivo.exercicioId,
      inicioInclusivo.iniciadaEm, inicioInclusivo.concluidaEm).expect(200);
    expect(reenvio.body.id).toBe(inicioInclusivo.id);
    const result = await get(personal, vinculo).expect(200).expect('Cache-Control', 'no-store');
    expect(result.body).toMatchObject({ autorizado: true, periodo: { inicio: '2026-03-08', fim: '2026-03-08' } });
    expect(result.body.sessoes.map((sessao: { id: string }) => sessao.id)).toEqual([inicioInclusivo.id, fimInclusivo.sessao.id]);
    expect(result.body.sessoes[0]).toMatchObject({ nomeFicha: 'Ficha 2', exercicios: [{ nome: 'Agachamento' }] });
    expect(result.body.sessoes.map((sessao: { id: string }) => sessao.id)).not.toEqual(expect.arrayContaining([
      anteriorAoInicio.sessao.id, depoisDoFim.sessao.id, sessaoDeOutroAluno.sessao.id,
    ]));
  });

  it('isola autorizações por vínculo, troca a autorização vigente e invalida cursores antigos', async () => {
    for (let i = 0; i < 21; i++) await criarSessao(vinculoHistorico, '2026-04-01T12:00:00Z', 10 + i);
    const body = { inicio: '2026-04-01', fim: '2026-04-30', fuso: 'UTC' };
    await post(aluno, vinculoHistorico, body).expect(200);
    await prisma.vinculoAcompanhamento.update({ where: { id: vinculoHistorico }, data: { encerradoEm: new Date() } });
    vinculoReaberto = await criarVinculo(outroPersonal, aluno);
    expect(vinculoReaberto).not.toBe(vinculoHistorico);
    await get(outroPersonal, vinculoHistorico).expect(404);
    await post(aluno, vinculo, body).expect(200);
    const outraSemAcesso = await get(outroPersonal, vinculoReaberto).expect(200);
    expect(outraSemAcesso.body).toMatchObject({ autorizado: false, sessoes: [] });
    await post(aluno, vinculoReaberto, body).expect(200);
    expect((await get(outroPersonal, vinculoReaberto).expect(200)).body.autorizado).toBe(true);
    await get(personal, vinculoReaberto).expect(404);
    const paginaA = await get(personal, vinculo).expect(200);
    expect(paginaA.body.proximoCursor).toEqual(expect.any(String));
    await get(outroPersonal, vinculoReaberto, paginaA.body.proximoCursor).expect(400);
    await post(aluno, vinculo, { ...body, inicio: '2026-04-02' }).expect(200);
    await get(personal, vinculo, paginaA.body.proximoCursor).expect(400);
    await get(personal, vinculoOutroAluno).expect(200).expect(({ body: page }) => expect(page.autorizado).toBe(false));
    await post(outroAluno, vinculo, body).expect(404);
  });

  it('revoga sem permitir consulta posterior com cursor e respeita a perda da habilitação profissional', async () => {
    for (let i = 0; i < 21; i++) await criarSessao(vinculo, '2026-05-10T12:00:00Z', 100 + i);
    await post(aluno, vinculo, { inicio: '2026-05-01', fim: '2026-05-31', fuso: 'UTC' }).expect(200);
    const primeira = await get(personal, vinculo).expect(200);
    const revogada = await deletar(aluno, vinculo).expect(200);
    expect(revogada.body.revogadoEm).toEqual(expect.any(String));
    await deletar(aluno, vinculo).expect(200, revogada.body);
    expect(primeira.body.proximoCursor).toEqual(expect.any(String));
    const seguinte = await get(personal, vinculo, primeira.body.proximoCursor).expect(200);
    expect(seguinte.body).toMatchObject({ autorizado: false, sessoes: [], proximoCursor: null });
    await post(aluno, vinculo, { inicio: '2026-05-01', fim: '2026-05-31', fuso: 'UTC' }).expect(200);
    await prisma.liberacaoPilotoProfissional.updateMany({ where: { userId: personal.id, revogadoEm: null }, data: { revogadoPor: 'fixture', revogadoEm: new Date() } });
    await get(personal, vinculo).expect(403);
    await prisma.liberacaoPilotoProfissional.create({ data: { userId: personal.id, concedidoPor: 'fixture', concedidoEm: new Date() } });
  });

  it('valida datas e fuso e documenta as quatro operações autenticadas', async () => {
    await post(aluno, vinculo, { inicio: '2026-02-30', fim: '2026-03-01', fuso: 'UTC' }).expect(400);
    await post(aluno, vinculo, { inicio: '2026-03-02', fim: '2026-03-01', fuso: 'UTC' }).expect(400);
    await post(aluno, vinculo, { inicio: '2026-03-01', fim: '2026-03-02', fuso: 'Mars/Olympus' }).expect(400);
    await post(outroAluno, vinculoOutroAluno, { inicio: '2026-03-01', fim: '2026-03-02', fuso: 'UTC' }).expect(200);
    await prisma.vinculoAcompanhamento.update({ where: { id: vinculoOutroAluno }, data: { encerradoEm: new Date() } });
    await post(outroAluno, vinculoOutroAluno, { inicio: '2026-03-01', fim: '2026-03-02', fuso: 'UTC' }).expect(404);
    await get(personal, vinculoOutroAluno).expect(404);
    const { paths, components } = SwaggerModule.createDocument(app, new DocumentBuilder().addBearerAuth().build());
    const alunoPaths = paths[`${rota}/aluno/{id}/compartilhamentos/sessoes`];
    const personalPath = paths[`${rota}/personal/{id}/compartilhamentos/sessoes`].get;
    expect(alunoPaths).toMatchObject({
      get: { security: [{ bearer: [] }], responses: { '200': { content: { 'application/json': { schema: { $ref: '#/components/schemas/ConfiguracaoCompartilhamentoResponseDto' } } } }, '204': { description: expect.any(String) } } },
      put: { security: [{ bearer: [] }] },
      delete: { security: [{ bearer: [] }], responses: { '200': { content: { 'application/json': { schema: { $ref: '#/components/schemas/ConfiguracaoCompartilhamentoResponseDto' } } } }, '204': { description: expect.any(String) } } },
    });
    expect(personalPath?.security).toEqual([{ bearer: [] }]);
    expect(personalPath?.responses['200']).toMatchObject({
      content: { 'application/json': { schema: { $ref: '#/components/schemas/PaginaSessoesCompartilhadasDto' } } },
    });
    const sessaoSchema = components?.schemas?.SessaoCompartilhadaDto as {
      properties?: { exercicios?: { items?: { $ref?: string } }; registros?: { items?: { $ref?: string } } };
    };
    expect(sessaoSchema?.properties?.exercicios?.items?.$ref).toBe('#/components/schemas/ExercicioCompartilhadoDto');
    expect(sessaoSchema?.properties?.registros?.items?.$ref).toBe('#/components/schemas/RegistroCompartilhadoDto');
    expect(alunoPaths?.put?.responses['400']).toMatchObject({ description: expect.any(String), content: { 'application/json': { schema: { $ref: '#/components/schemas/ErroCompartilhamentoDto' } } } });
  });
});
